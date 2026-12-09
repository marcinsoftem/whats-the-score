# Wdrożenie "What's The Score?" na VPS (Docker + SQLite)

Aplikacja działa jako **jeden kontener** (Next.js w trybie `standalone`). Dane są w pliku SQLite
w wolumenie `/data`, e-maile (kody potwierdzające rejestrację i reset hasła) wysyła **Resend**.

```
Internet ──TLS──▶ reverse proxy (Caddy / nginx) ──▶ 127.0.0.1:3000 ──▶ kontener whats-the-score ──▶ /data/wts.db
```

## 1. Resend

1. W [Resend](https://resend.com) → *Domains* zweryfikuj domenę (rekordy SPF/DKIM u dostawcy DNS).
2. W *API Keys* utwórz klucz z uprawnieniem **Sending access** (np. `wts-production`).
3. Adres nadawcy (`EMAIL_FROM`) musi być w zweryfikowanej domenie.

Bez `RESEND_API_KEY` aplikacja nie wysyła poczty, tylko wypisuje kody do logów kontenera
(`docker logs whats-the-score`) – wygodne lokalnie, **nie** do produkcji.

## 2. Konfiguracja na serwerze

Na serwerze potrzebny jest Docker z wtyczką Compose i logowanie po SSH kluczem. Kodu źródłowego na serwerze
nie ma — obraz budowany jest lokalnie przez `deploy.sh` (rozdz. 3). Katalog wdrożenia (domyślnie
`/opt/whats-the-score`) zawiera tylko `compose.yaml` i `.env`.

Pierwsze wdrożenie: `./deploy.sh` wgra obraz i `.env.example`, po czym zatrzyma się z prośbą o `.env`:

```bash
ssh vps
sudo cp /opt/whats-the-score/.env.example /opt/whats-the-score/.env
sudo chmod 600 /opt/whats-the-score/.env
sudo nano /opt/whats-the-score/.env      # RESEND_API_KEY, EMAIL_FROM
```

Następnie lokalnie `./deploy.sh --image whats-the-score:<wersja>` (komunikat podaje gotowe polecenie).

Zmienne:

| Zmienna          | Domyślnie               | Opis                                                        |
|------------------|-------------------------|-------------------------------------------------------------|
| `RESEND_API_KEY` | –                       | Klucz API Resend (`re_...`)                                 |
| `EMAIL_FROM`     | `What's The Score? <no-reply@whatsthescore.art>` | Nadawca e-maili                    |
| `DATABASE_PATH`  | `/data/wts.db` (w obrazie) | Ścieżka do pliku SQLite – w Dockerze nie ustawiaj        |
| `COOKIE_SECURE`  | `true` w produkcji      | Ustaw `false` tylko do testów po czystym `http://`          |
| `WTS_IMAGE`      | `whats-the-score:latest` | Uruchamiany obraz – ustawia go `deploy.sh`                 |

## 3. Wdrożenie (`deploy.sh`)

Lokalnie, w katalogu repozytorium, jednorazowo utwórz `deploy.local.env` (poza gitem):

```bash
WTS_SSH=deploy@vps.example.pl     # albo alias z ~/.ssh/config
# WTS_REMOTE_DIR=/opt/whats-the-score
# WTS_REMOTE_SUDO=                # pusty, gdy użytkownik SSH jest w grupie docker i może pisać w katalogu wdrożenia
# WTS_PLATFORM=linux/arm64        # dla serwera ARM
```

Każde wdrożenie:

```bash
./deploy.sh              # kolejny numer: v1.0.3 → v1.0.4
./deploy.sh v1.1.0       # konkretny numer (wyższy od ostatniego)
./deploy.sh --help       # pozostałe opcje
```

Skrypt buduje obraz `whats-the-score:<wersja>` z bieżącego commita, przesyła go po SSH, robi kopię bazy
(`/data/wts.db.pre-deploy`), podmienia kontener i czeka na stan *healthy*. Dopiero po udanym wdrożeniu tworzy
tag gita `v<wersja>` i wypycha go do `origin`. Pierwszy tag bierze numer z `package.json`. Wersja jest widoczna
w aplikacji (Ustawienia → O aplikacji).

Na serwerze zostają 3 ostatnie obrazy — powrót do poprzedniej wersji bez budowania:

```bash
./deploy.sh --image whats-the-score:1.0.3
```

Stan na serwerze: `cd /opt/whats-the-score && sudo docker compose ps` / `sudo docker compose logs -f`.

Przejście z dotychczasowego wdrożenia z klonu repozytorium (`docker compose up -d --build` w `~/whats-the-score`):
skopiuj `.env` do katalogu wdrożenia i usuń z niego `DATABASE_PATH`, jeśli tam jest. Nazwa projektu Compose
jest stała (`whats-the-score`), więc nowy kontener użyje tego samego wolumenu z danymi.

Kontener słucha tylko na `127.0.0.1:3000`. Przed nim musi stać reverse proxy z TLS, np. **Caddy**
(`/etc/caddy/Caddyfile`):

```
whatsthescore.art {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy sam pobierze certyfikat Let's Encrypt. Proxy musi przekazywać nagłówek `Host`
(Caddy i typowa konfiguracja nginx z `proxy_set_header Host $host;` to robią) – Next.js
porównuje go z `Origin` przy server actions.

## 4. Migracja danych z Supabase (jednorazowo)

Skrypt kopiuje użytkowników (razem z hashami haseł bcrypt – **hasła pozostają bez zmian**),
profile, mecze, turnieje, medale i ulubionych. Identyfikatory są zachowane.

Uruchom lokalnie (Node ≥ 22.18):

```bash
npm ci
# Supabase → Project Settings → Database → Connection string → "Session pooler"
SUPABASE_DB_URL="postgresql://postgres.<ref>:<hasło>@aws-0-<region>.pooler.supabase.com:5432/postgres" \
DATABASE_PATH=./data/wts.db \
npm run import:supabase
```

Skrypt odmówi zapisu do bazy, która ma już użytkowników. Następnie wgraj plik do wolumenu na VPS
(podmiana usuwa też pliki `-wal`/`-shm` pustej bazy i ustawia właściciela na użytkownika `node`):

```bash
scp data/wts.db vps:/tmp/import.db
ssh vps
cd /opt/whats-the-score && sudo mv /tmp/import.db . && sudo -s
docker compose stop app
docker compose run --rm --no-deps -u root -v "$PWD/import.db:/import/wts.db" --entrypoint sh app -c \
  'rm -f /data/wts.db /data/wts.db-wal /data/wts.db-shm && cp /import/wts.db /data/wts.db && chown node:node /data/wts.db'
docker compose start app
rm import.db
```

Konta bez potwierdzonego e-maila po imporcie dalej wymagają kodu – przy logowaniu można
poprosić o nowy („Wyślij kod ponownie”).

## 5. Kopie zapasowe

SQLite w trybie WAL – nie kopiuj samego pliku podczas pracy aplikacji, użyj API backupu:

```bash
docker compose exec app node -e "require('better-sqlite3')('/data/wts.db').backup('/data/backup.db').then(()=>console.log('ok'))"
docker compose cp app:/data/backup.db ./backup-$(date +%F).db
```

Warto wpiąć to w crona (np. codziennie) i trzymać kopie poza serwerem.

## 6. Odtworzenie kopii sprzed wdrożenia

`deploy.sh` przed każdą podmianą kontenera zapisuje `/data/wts.db.pre-deploy`. Gdy nowa wersja zmieniła
schemat bazy i trzeba wrócić do poprzedniej:

```bash
cd /opt/whats-the-score && sudo -s
docker compose stop app
docker compose run --rm --no-deps -u root --entrypoint sh app -c \
  'cd /data && rm -f wts.db-wal wts.db-shm && cp wts.db.pre-deploy wts.db && chown node:node wts.db'
exit
```

Potem lokalnie `./deploy.sh --image whats-the-score:<poprzednia wersja>`.
