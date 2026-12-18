#!/usr/bin/env bash
# What's The Score? — wdrożenie na VPS jednym poleceniem (deploy/README.md): buduje obraz lokalnie, przesyła go
# na serwer i podmienia działający kontener.
#
#   ./deploy.sh                          # build z bieżącego commita, wysyłka, podmiana kontenera; po udanym
#                                        # wdrożeniu tag gita o 1 większy od ostatniego (v1.1.1 → v1.1.2)
#   ./deploy.sh v1.2.0                   # j.w., ale z podanym tagiem
#   ./deploy.sh --allow-dirty            # z niezacommitowanymi zmianami (wersja z sufiksem -dirty-<czas>,
#                                        # bez tagu gita)
#   ./deploy.sh --image whats-the-score:1.0.3
#                                        # bez budowania: obraz, który już jest na serwerze (np. powrót do
#                                        # poprzedniej wersji albo ponowienie po utworzeniu .env)
#
# Wersja = tag gita: nowy tag wydania (v1.4.0 → whats-the-score:1.4.0) albo istniejący tag bieżącego commita, gdy
# commit już go ma (wtedy nowy nie powstaje). Pierwszy tag (gdy w repozytorium nie ma żadnego) bierze numer
# z package.json. Tag jest tworzony (annotated) i wypychany do origin dopiero po udanym wdrożeniu. Wersja trafia
# do tagu obrazu i do aplikacji (Ustawienia → O aplikacji).
#
# Konfiguracja — plik deploy.local.env obok skryptu (poza gitem) albo zmienne środowiskowe (mają pierwszeństwo):
#   WTS_SSH             (wymagane) cel SSH, np. deploy@vps.example.pl albo alias z ~/.ssh/config
#   WTS_REMOTE_DIR      katalog wdrożenia na serwerze (compose.yaml, .env)         domyślnie /opt/whats-the-score
#   WTS_PLATFORM        architektura serwera dla docker build                     domyślnie linux/amd64
#   WTS_REMOTE_SUDO     prefiks uprawnień na serwerze; pusty, gdy użytkownik SSH jest w grupie docker
#                       i może pisać w WTS_REMOTE_DIR                             domyślnie "sudo"
#   WTS_KEEP_IMAGES     ile najnowszych obrazów zostawić na serwerze do powrotu   domyślnie 3
#   WTS_WAIT_TIMEOUT    ile sekund czekać na stan healthy nowego kontenera        domyślnie 300
#
# Dane (baza SQLite i kopie w backups/) są w katalogu WTS_DATA_DIR na serwerze (domyślnie /srv/whats-the-score/data);
# skrypt tworzy go i ustawia właściciela. Baza z dawnego wolumenu whats-the-score_wts-data jest przenoszona do tego
# katalogu jednorazowo, przy pierwszym wdrożeniu (wolumen zostaje — usuń go ręcznie po sprawdzeniu).
#
# Obraz trafia najpierw do katalogu tymczasowego w katalogu domowym użytkownika SSH (bez sudo). Instalację
# i podmianę kontenera wykonuje jedna interaktywna sesja SSH — sudo pyta o hasło najwyżej raz.
set -euo pipefail

cd "$(dirname "$0")"

IMAGE_REPO=whats-the-score

log() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
die() { printf '\033[31mBłąd: %s\033[0m\n' "$*" >&2; exit 1; }

# --- Część wykonywana na serwerze -----------------------------------------------------------------
# Przesyłana jako skrypt (declare -f) i uruchamiana przez bash na serwerze, z uprawnieniami WTS_REMOTE_SUDO.
# Katalog danych z hosta (WTS_DATA_DIR w .env, jak ${WTS_DATA_DIR:-/srv/whats-the-score/data} w compose.yaml): tworzy
# go, przenosi do niego bazę z dawnego wolumenu whats-the-score_wts-data (raz, gdy katalog nie ma jeszcze bazy)
# i ustawia właściciela na użytkownika aplikacji z obrazu (kontener nie działa jako root, więc sam by tego nie zrobił).
prepare_data_dir() {
    local dir=$1 image=$2 data volume uid gid
    data=$(sed -n 's/^WTS_DATA_DIR=//p' "$dir/.env" | tail -n 1)
    data=${data%\"}
    data=${data#\"}
    data=${data:-/srv/whats-the-score/data}
    [[ $data == /* ]] || data="$dir/${data#./}"
    data=${data%/}
    mkdir -p "$data"

    if [[ ! -f $data/wts.db ]] \
        && volume=$(docker volume inspect -f '{{.Mountpoint}}' whats-the-score_wts-data 2>/dev/null) \
        && [[ -f $volume/wts.db ]]; then
        log "Przenoszę bazę z wolumenu whats-the-score_wts-data do $data (jednorazowo; wolumen zostaje)"
        # Zatrzymany kontener = spójne pliki bazy (bez zapisów w trakcie kopiowania, -wal/-shm razem z bazą).
        if docker inspect whats-the-score >/dev/null 2>&1; then
            docker stop whats-the-score >/dev/null
        fi
        cp -a "$volume/." "$data/"
        echo "Skopiowano: $(ls -A "$data" | tr '\n' ' ')"
        echo "Po sprawdzeniu działania usuń wolumen: sudo docker volume rm whats-the-score_wts-data"
    fi

    uid=$(docker run --rm --entrypoint id "$image" -u)
    gid=$(docker run --rm --entrypoint id "$image" -g)
    chown -R "$uid:$gid" "$data"
    echo "Dane: $data (właściciel $uid:$gid)"
}

# Argumenty: katalog tymczasowy, katalog wdrożenia, obraz, liczba obrazów do zachowania, limit czekania (s).
remote_deploy() {
    local stage=$1 dir=$2 image=$3 keep=$4 wait_timeout=$5
    local repo=${image%%:*}

    if [[ -f $stage/image.tar.gz ]]; then
        log "Wczytuję obraz $image"
        docker load -i "$stage/image.tar.gz"
    fi
    docker image inspect "$image" >/dev/null 2>&1 \
        || die "obrazu $image nie ma na serwerze (dostępne: docker image ls $repo)"

    # .env (konfiguracja i sekrety) zostaje nietknięty poza WTS_IMAGE; .env.example pokazuje nowe zmienne.
    mkdir -p "$dir"
    install -m 644 "$stage/compose.yaml" "$stage/.env.example" "$dir/"
    cd "$dir"
    if [[ ! -f .env ]]; then
        die "brak $dir/.env. Pierwsze wdrożenie: na serwerze cp $dir/.env.example $dir/.env && chmod 600 $dir/.env,
uzupełnij wartości (deploy/README.md, rozdz. 2), potem lokalnie: ./deploy.sh --image $image"
    fi

    local previous
    previous=$(sed -n 's/^WTS_IMAGE=//p' .env | tail -n 1)

    log "Ustawiam WTS_IMAGE=$image (poprzednio: ${previous:-brak})"
    if grep -q '^WTS_IMAGE=' .env; then
        # sed -i zachowuje właściciela i uprawnienia (600) pliku z sekretami.
        sed -i "s|^WTS_IMAGE=.*|WTS_IMAGE=$image|" .env
    else
        printf '\nWTS_IMAGE=%s\n' "$image" >>.env
    fi

    prepare_data_dir "$dir" "$image"

    # Krótka przerwa: stary kontener się zatrzymuje, nowy startuje (jedna instancja SQLite). Jeśli nowa wersja
    # zmienia schemat, aplikacja przed migracją zapisuje kopię backups/wts-pre-migration-*.db.
    log "Podmieniam kontener (czekam na stan healthy, maks. ${wait_timeout} s)"
    if ! docker compose up -d --no-build --wait --wait-timeout "$wait_timeout"; then
        printf '\n\033[31mNowa wersja nie osiągnęła stanu healthy. Ostatnie logi:\033[0m\n' >&2
        docker compose logs --tail=80 app >&2 || true
        if [[ -n $previous && $previous != "$image" ]]; then
            printf '\nPowrót do poprzedniej wersji (lokalnie): ./deploy.sh --image %s\n' "$previous" >&2
            printf 'Jeśli nowa wersja wykonała już migrację schematu, poprzednia nie wystartuje — trzeba też\n' >&2
            printf 'odtworzyć kopię backups/wts-pre-migration-*.db (deploy/README.md, rozdz. 6).\n' >&2
        fi
        exit 1
    fi
    docker compose ps app

    log "Porządkuję stare obrazy (zostaje $keep najnowszych oraz poprzedni)"
    # docker image ls zwraca obrazy od najnowszego.
    local kept=0 old
    while read -r old; do
        if [[ $old == "$image" || $old == "$previous" ]] || ((kept < keep)); then
            kept=$((kept + 1))
            continue
        fi
        # Obrazu używanego przez inny kontener nie da się usunąć — to nie błąd wdrożenia.
        if docker image rm "$old" >/dev/null; then
            echo "Usunięto $old"
        fi
    done < <(docker image ls "$repo" --format '{{.Repository}}:{{.Tag}}' | grep -v ':<none>$')
    docker image prune -f >/dev/null
}

# --- Część lokalna ----------------------------------------------------------------------------------
allow_dirty=false
image=""
release_tag=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --allow-dirty) allow_dirty=true ;;
        --image)
            [[ $# -ge 2 ]] || die "--image wymaga nazwy obrazu, np. $IMAGE_REPO:1.0.3"
            image=$2
            shift
            ;;
        v*)
            [[ -z $release_tag ]] || die "podano więcej niż jeden tag: $release_tag, $1"
            release_tag=$1
            ;;
        -h | --help) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"; exit 0 ;;
        *) die "nieznana opcja: $1 (zobacz --help)" ;;
    esac
    shift
done

if [[ -f deploy.local.env ]]; then
    # Zmienne podane w wywołaniu (np. WTS_SSH=inny ./deploy.sh) mają pierwszeństwo przed plikiem.
    overrides=$(declare -p WTS_SSH WTS_REMOTE_DIR WTS_PLATFORM WTS_REMOTE_SUDO WTS_KEEP_IMAGES \
        WTS_WAIT_TIMEOUT 2>/dev/null || true)
    # shellcheck source=/dev/null
    source deploy.local.env
    eval "$overrides"
fi
: "${WTS_SSH:?Ustaw WTS_SSH (np. w deploy.local.env), np. WTS_SSH=deploy@vps.example.pl}"
REMOTE_DIR=${WTS_REMOTE_DIR:-/opt/whats-the-score}
PLATFORM=${WTS_PLATFORM:-linux/amd64}
SUDO=${WTS_REMOTE_SUDO-sudo}
KEEP_IMAGES=${WTS_KEEP_IMAGES:-3}
WAIT_TIMEOUT=${WTS_WAIT_TIMEOUT:-300}

# Polecenia nieinteraktywne (bez sudo) — BatchMode: brak klucza SSH kończy się błędem zamiast pytania o hasło.
remote() { ssh -o BatchMode=yes "$WTS_SSH" "$@"; }

command -v docker >/dev/null || die "brak polecenia docker"

GIT_REMOTE=origin
RELEASE_TAG_PATTERN='^v[0-9]+\.[0-9]+\.[0-9]+$'

# Najwyższy tag wydania vX.Y.Z (porządek numeryczny, nie leksykalny: v1.10.0 > v1.9.0); pusty, gdy brak.
latest_release_tag() {
    git tag --list 'v[0-9]*' --sort=-v:refname | { grep -E "$RELEASE_TAG_PATTERN" || true; } | sed -n 1p
}

# Czy tag wydania $1 jest wyższy od $2 (oba vX.Y.Z) — porównanie liczbowe kolejnych składników.
release_tag_greater() {
    local a b i
    IFS=. read -r -a a <<<"${1#v}"
    IFS=. read -r -a b <<<"${2#v}"
    for i in 0 1 2; do
        # 10# — składniki z zerem wiodącym (v1.08.0) nie są liczbami ósemkowymi.
        ((10#${a[i]} == 10#${b[i]})) || return $((10#${a[i]} < 10#${b[i]}))
    done
    return 1
}

tag_commit=""
build=true
version=""
if [[ -n $image ]]; then
    build=false
    [[ -z $release_tag ]] || die "--image wdraża istniejący obraz — tagu gita $release_tag nie da się z nim połączyć"
else
    command -v git >/dev/null || die "brak polecenia git"
    dirty=false
    [[ -z $(git status --porcelain) ]] || dirty=true
    if $dirty && ! $allow_dirty; then
        die "są niezacommitowane zmiany — zacommituj je albo użyj --allow-dirty"
    fi
    # Tag oznacza dokładnie wdrożony kod — przy niezacommitowanych zmianach nie byłby prawdziwy.
    if $dirty && [[ -n $release_tag ]]; then
        die "tag $release_tag wymaga czystego drzewa roboczego (bez --allow-dirty)"
    fi

    if ! $dirty; then
        # Tagi z origin przed wyliczeniem numeru: inaczej kolejny numer mógłby kolidować z tagiem wypchniętym
        # z innego komputera, a push tagu na końcu nie udałby się dopiero po wdrożeniu.
        log "Pobieram tagi z $GIT_REMOTE"
        git fetch --tags --quiet "$GIT_REMOTE" || die "nie udało się pobrać tagów z $GIT_REMOTE"
        tag_commit=$(git rev-parse HEAD)
        if [[ -n $release_tag ]]; then
            [[ $release_tag =~ $RELEASE_TAG_PATTERN ]] \
                || die "nieprawidłowy tag: $release_tag (oczekiwany format v<major>.<minor>.<patch>, np. v1.2.0)"
            ! git rev-parse -q --verify "refs/tags/$release_tag" >/dev/null || die "tag $release_tag już istnieje"
            # Niższy numer zaburzyłby kolejność wydań: kolejne ./deploy.sh liczyłoby od najwyższego tagu, a git
            # describe przypisywałby późniejsze commity do starszej wersji.
            latest=$(latest_release_tag)
            if [[ -n $latest ]] && ! release_tag_greater "$release_tag" "$latest"; then
                die "tag $release_tag nie jest wyższy od ostatniego $latest"
            fi
        else
            head_tag=$(git describe --tags --exact-match --match 'v[0-9]*' HEAD 2>/dev/null || true)
            if [[ -n $head_tag ]]; then
                # Ponowne wdrożenie tego samego commita — drugi tag na nim niczego by nie wnosił.
                echo "Commit ma już tag $head_tag — nowy tag nie zostanie utworzony"
            else
                latest=$(latest_release_tag)
                if [[ -z $latest ]]; then
                    # Pierwsze wydanie: numer z package.json (dotychczasowa wersja aplikacji).
                    pkg_version=$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' package.json | head -n 1)
                    release_tag="v${pkg_version:-0.0.1}"
                    [[ $release_tag =~ $RELEASE_TAG_PATTERN ]] || release_tag=v0.0.1
                else
                    IFS=. read -r major minor patch <<<"${latest#v}"
                    release_tag="v$major.$minor.$((patch + 1))"
                fi
            fi
        fi
        [[ -z $release_tag ]] || echo "Wydanie $release_tag (ostatni tag: $(latest_release_tag))"
    fi

    # Wersja z tagu gita v<numer>: jednoznacznie przypięta do commita, więc wiadomo, jaki kod działa na serwerze,
    # i można wrócić do poprzedniej wersji po numerze. Nowy tag powstaje dopiero po wdrożeniu, więc jego numer
    # podajemy wprost. Bez tagów — skrót commita (--always).
    if [[ -n $release_tag ]]; then
        version=${release_tag#v}
    else
        version=$(git describe --tags --match 'v[0-9]*' --always)
        version=${version#v}
    fi
    if $dirty; then
        version="$version-dirty-$(date +%Y%m%d%H%M%S)"
    fi
    image="$IMAGE_REPO:$version"
fi
# Tag trafia do .env, sed i poleceń zdalnych — tylko bezpieczne znaki.
[[ $image =~ ^$IMAGE_REPO:[A-Za-z0-9._-]+$ ]] || die "nieprawidłowa nazwa obrazu: $image"

log "Sprawdzam serwer $WTS_SSH"
remote_arch=$(remote "uname -m") || die "brak połączenia SSH z $WTS_SSH (wymagane logowanie kluczem)"
case "$remote_arch" in
    x86_64) remote_platform=linux/amd64 ;;
    aarch64 | arm64) remote_platform=linux/arm64 ;;
    *) remote_platform=unknown ;;
esac
[[ $remote_platform == "$PLATFORM" ]] \
    || die "serwer ma architekturę $remote_arch, a obraz byłby dla $PLATFORM — ustaw WTS_PLATFORM"
# `docker compose version` nie łączy się z demonem — sprawdza samą instalację, bez uprawnień do Dockera.
remote "docker compose version >/dev/null" || die "na serwerze brak Dockera z wtyczką Compose"

if $build; then
    log "Buduję obraz $image ($PLATFORM)"
    docker build --platform "$PLATFORM" --build-arg "APP_VERSION=$version" --tag "$image" .
fi

# Katalog tymczasowy w $HOME (nie /tmp — bywa małym tmpfs); usuwany po wdrożeniu albo przy przerwaniu skryptu.
# shellcheck disable=SC2016 # $HOME ma się rozwinąć na serwerze
stage=$(remote 'mktemp -d "$HOME/.wts-upload.XXXXXX"')
stage_q=$(printf '%q' "$stage")
local_archive_dir=""
cleanup() {
    if [[ -n ${stage:-} ]]; then
        remote "rm -rf $stage_q" || true
    fi
    if [[ -n $local_archive_dir ]]; then
        rm -rf "$local_archive_dir"
    fi
}
trap cleanup EXIT

log "Przesyłam na serwer"
if $build; then
    size=$(docker image inspect --format '{{.Size}}' "$image")
    echo "Obraz: $((size / 1024 / 1024)) MB (przesyłany skompresowany)"
    if command -v pv >/dev/null; then
        # Jeden strumień bez pliku pośredniego; pasek liczy bajty przed kompresją, więc rozmiar jest znany z góry.
        docker save "$image" | pv --size "$size" --name obraz | gzip -1 | remote "cat > $stage_q/image.tar.gz"
    else
        # Bez pv: archiwum lokalnie, wysyłka przez scp — ma wbudowany pasek postępu (brew install pv daje
        # jeden pasek dla pakowania i wysyłki, bez pliku tymczasowego).
        # Katalog tymczasowy, by plik miał czytelną nazwę — scp pokazuje ją przy pasku postępu.
        local_archive_dir=$(mktemp -d "${TMPDIR:-/tmp}/wts-image.XXXXXX")
        local_archive="$local_archive_dir/${image/:/-}.tar.gz"
        echo "Pakuję obraz…"
        docker save "$image" | gzip -1 >"$local_archive"
        # Ścieżka bez escapowania: scp w trybie SFTP (domyślnym w OpenSSH 9+) nie interpretuje jej przez powłokę.
        scp -o BatchMode=yes "$local_archive" "$WTS_SSH:$stage/image.tar.gz"
        rm -rf "$local_archive_dir"
        local_archive_dir=""
    fi
fi
remote "cat > $stage_q/compose.yaml" <compose.yaml
remote "cat > $stage_q/.env.example" <deploy/.env.example
{
    echo 'set -euo pipefail'
    declare -f log die prepare_data_dir remote_deploy
    printf 'remote_deploy %q %q %q %q %q\n' "$stage" "$REMOTE_DIR" "$image" "$KEEP_IMAGES" "$WAIT_TIMEOUT"
} | remote "cat > $stage_q/remote-deploy.sh"

log "Wdrażam na serwerze${SUDO:+ (sudo może zapytać o hasło)}"
# Katalog tymczasowy należy do użytkownika SSH — usuwa go ten użytkownik, niezależnie od wyniku wdrożenia.
ssh -t "$WTS_SSH" "$SUDO bash $stage_q/remote-deploy.sh; rc=\$?; rm -rf $stage_q; exit \$rc"
stage=""

log "Wdrożono $image"

if [[ -n $release_tag ]]; then
    # Po wdrożeniu, nie przed: nieudane wdrożenie nie zostawia tagu i można je ponowić z tym samym numerem.
    log "Ustawiam tag $release_tag i wypycham do $GIT_REMOTE"
    git tag -a "$release_tag" -m "Wydanie ${release_tag#v}" "$tag_commit"
    git push "$GIT_REMOTE" "refs/tags/$release_tag" \
        || die "tag $release_tag utworzono lokalnie, ale nie wypchnięto — ponów: git push $GIT_REMOTE $release_tag"
fi
