# Wdrożenie "What's The Score?" na VPS (Docker + SQLite)

Aplikacja działa jako **jeden kontener** (Next.js w trybie `standalone`). Dane są w pliku SQLite
w katalogu hosta `WTS_DATA_DIR` (domyślnie `/srv/whats-the-score/data`, w kontenerze `/data`), e-maile (kody potwierdzające rejestrację i reset hasła) wysyła **Resend**.

```
Internet ──TLS──▶ reverse proxy (Caddy / nginx) ──▶ 127.0.0.1:3000 ──▶ kontener whats-the-score ──▶ /srv/whats-the-score/data/wts.db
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
| `WTS_DATA_DIR`   | `/srv/whats-the-score/data` | Katalog danych na serwerze (baza i kopie), w kontenerze `/data` |
| `WTS_BACKUP_ENABLED` | `true`              | Codzienna kopia bazy (rozdz. 5)                             |
| `WTS_BACKUP_HOUR`    | `3`                 | Godzina codziennej kopii (strefa `WTS_TIMEZONE`)            |
| `WTS_BACKUP_RETENTION` | `14`              | Ile najnowszych kopii każdego rodzaju zostawić             |
| `WTS_TIMEZONE`   | `Europe/Warsaw`         | Strefa godziny kopii i znaczników w nazwach plików          |
| `WTS_AUTHOR_PASSWORD` | –                  | Hasło domyślnego użytkownika `marcin@softem.pl` w nowej bazie i po resecie (rozdz. 7) |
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

Skrypt buduje obraz `whats-the-score:<wersja>` z bieżącego commita, przesyła go po SSH, przygotowuje katalog
danych (tworzy go i ustawia właściciela na użytkownika `node` z obrazu), podmienia kontener i czeka na stan
*healthy*. Dopiero po udanym wdrożeniu tworzy
tag gita `v<wersja>` i wypycha go do `origin`. Pierwszy tag bierze numer z `package.json`. Wersja jest widoczna
w aplikacji (Ustawienia → O aplikacji).

Na serwerze zostają 3 ostatnie obrazy — powrót do poprzedniej wersji bez budowania:

```bash
./deploy.sh --image whats-the-score:1.0.3
```

Stan na serwerze: `cd /opt/whats-the-score && sudo docker compose ps` / `sudo docker compose logs -f`.

Dane leżą w katalogu na serwerze `WTS_DATA_DIR` (domyślnie `/srv/whats-the-score/data`), montowanym w kontenerze
jako `/data`:

```
/srv/whats-the-score/data/
├── wts.db (+ -wal, -shm)
└── backups/
    ├── wts-daily-RRRRMMDD-GGMMSS.db
    └── wts-pre-migration-RRRRMMDD-GGMMSS.db
```

Bazę z dawnego wolumenu Dockera `whats-the-score_wts-data` `deploy.sh` przenosi jednorazowo, przy pierwszym
wdrożeniu tej wersji (gdy katalog danych nie ma jeszcze `wts.db`). Wolumen zostaje — usuń go ręcznie
(`sudo docker volume rm whats-the-score_wts-data`) po sprawdzeniu działania. Zmienna `DATABASE_PATH` nie jest już
używana — usuń ją z `.env` na serwerze, jeśli tam jest.

### 3.1. nginx z TLS

Kontener słucha tylko na `127.0.0.1:3000`. Przed nim stoi nginx z certyfikatem Let's Encrypt —
konfiguracja w `deploy/nginx/whats-the-score.conf` (domena `whatsthescore.art`, `www` przekierowane na nią).

Rekordy DNS `A`/`AAAA` dla `whatsthescore.art` i `www.whatsthescore.art` muszą już wskazywać na VPS.
Na serwerze (Debian/Ubuntu):

```bash
sudo apt install nginx certbot python3-certbot-nginx

# 1. Certyfikat — przed włączeniem konfiguracji (bez plików certyfikatu `nginx -t` nie przejdzie).
#    Plugin nginx sam obsłuży weryfikację na porcie 80 i później automatyczne odnawianie (timer certbot).
sudo certbot certonly --nginx -d whatsthescore.art -d www.whatsthescore.art

# 2. Konfiguracja (z lokalnego repozytorium: scp deploy/nginx/whats-the-score.conf vps:/tmp/)
sudo cp /tmp/whats-the-score.conf /etc/nginx/sites-available/
sudo ln -s ../sites-available/whats-the-score.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# 3. Sprawdzenie
curl -I https://whatsthescore.art/api/health
sudo certbot renew --dry-run
```

Bez rekordu DNS dla `www` usuń z konfiguracji blok `server_name www.whatsthescore.art` (port 443),
`www.whatsthescore.art` z bloku portu 80 i `-d www.whatsthescore.art` z polecenia certbota.

Dlaczego tak:
- `proxy_set_header Host $host` — Next.js porównuje `Host` z `Origin` przy server actions; inny `Host` kończy się
  błędem przy każdym formularzu.
- `X-Forwarded-For $remote_addr` (nadpisany, nie dopisany) — limit prób logowania liczy po pierwszym adresie
  z tego nagłówka; dopisywanie pozwoliłoby klientowi podać dowolny adres i obejść limit.
- `proxy_buffering off` — strumieniowanie stron (Suspense / `loading.tsx`).
- `/_next/static/` z `immutable` — pliki mają hash w nazwie, nowa wersja ma nowe nazwy.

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

Skrypt odmówi zapisu do bazy, która ma już użytkowników. Następnie wgraj plik do katalogu danych na VPS
(podmiana usuwa też pliki `-wal`/`-shm` pustej bazy i ustawia właściciela na użytkownika `node`):

```bash
scp data/wts.db vps:/tmp/import.db
ssh vps
cd /opt/whats-the-score && sudo -s
docker compose stop app
D=/srv/whats-the-score/data
rm -f $D/wts.db $D/wts.db-wal $D/wts.db-shm && mv /tmp/import.db $D/wts.db && chown 1000:1000 $D/wts.db
docker compose start app
```

Konta bez potwierdzonego e-maila po imporcie dalej wymagają kodu – przy logowaniu można
poprosić o nowy („Wyślij kod ponownie”).

## 5. Kopie zapasowe

Jak w WF i Rozlicz Piasta: aplikacja robi kopie przez `VACUUM INTO` (spójne mimo pracy aplikacji i trybu WAL),
sprawdza każdą `PRAGMA quick_check` i zapisuje w `WTS_DATA_DIR/backups`:

- **codziennie o 3:00** (czas polski) — `wts-daily-*.db`;
- **przed migracją schematu** — gdy nowa wersja zmienia schemat bazy z danymi, przy pierwszym otwarciu bazy
  (`wts-pre-migration-*.db`). Nieudana kopia zatrzymuje migrację, a `/api/health` zgłasza błąd, więc
  `deploy.sh` nie uzna wdrożenia za udane.

Z każdego rodzaju zostaje 14 najnowszych kopii. Ustawienia: `WTS_BACKUP_ENABLED`, `WTS_BACKUP_HOUR`,
`WTS_BACKUP_RETENTION`, `WTS_TIMEZONE`. W logach (`sudo docker compose logs app | grep backup`):
`Utworzono kopię bazy …` albo `Codzienna kopia bazy nie powiodła się`.

Kopie są na tym samym dysku co baza — przed utratą serwera chroni dopiero kopiowanie ich gdzie indziej, np.
`/etc/cron.d/whats-the-score-offsite`:

```
30 4 * * * root rsync -a /srv/whats-the-score/data/backups/ backup@inny-serwer:whats-the-score-backups/
```

Nie kopiuj działającego `wts.db` — tylko pliki z `backups/`.

## 6. Odtworzenie bazy z kopii

Np. powrót do poprzedniej wersji po migracji schematu (kopia `wts-pre-migration-*`) albo cofnięcie błędu
w danych (kopia `wts-daily-*`). Bieżąca baza jest odkładana obok, nie usuwana:

```bash
cd /opt/whats-the-score && sudo -s
D=/srv/whats-the-score/data
ls -1 $D/backups/                                       # wybierz kopię
docker compose stop app
mkdir $D/before-restore-$(date +%Y%m%d-%H%M%S)
mv $D/wts.db $D/wts.db-wal $D/wts.db-shm $D/before-restore-*/ 2>/dev/null
cp $D/backups/wts-pre-migration-RRRRMMDD-GGMMSS.db $D/wts.db && chown 1000:1000 $D/wts.db
docker compose start app                                # albo lokalnie: ./deploy.sh --image whats-the-score:<poprzednia wersja>
exit
```

## 7. Reset danych

Usuwa wszystkie konta, graczy, mecze i turnieje i zostawia tylko domyślnego użytkownika **Marcin**
(`marcin@softem.pl`, autor w Ustawienia → O aplikacji) z hasłem z `WTS_AUTHOR_PASSWORD`. Bez tej zmiennej konto
nie ma hasła; ustawiasz je przez „Nie pamiętam hasła”. Tego samego użytkownika aplikacja tworzy sama w nowej,
pustej bazie.

Przed resetem skrypt robi kopię `backups/wts-pre-reset-*.db`, z której można wrócić (rozdz. 6). Kontenera nie
trzeba zatrzymywać, ale wszyscy zostają wylogowani. Skrypt pyta o potwierdzenie (wpisz `RESET`):

```bash
ssh vps
sudo docker exec -it whats-the-score node scripts/reset-data.mts
```

Lokalnie: `npm run db:reset` (baza z `WTS_DATA_DIR`, domyślnie `./data`).
