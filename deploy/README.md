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

```bash
git clone <repo> whats-the-score && cd whats-the-score
cp .env.local.example .env
nano .env        # RESEND_API_KEY, EMAIL_FROM
```

Zmienne:

| Zmienna          | Domyślnie               | Opis                                                        |
|------------------|-------------------------|-------------------------------------------------------------|
| `RESEND_API_KEY` | –                       | Klucz API Resend (`re_...`)                                 |
| `EMAIL_FROM`     | `What's The Score? <no-reply@whatsthescore.art>` | Nadawca e-maili                    |
| `DATABASE_PATH`  | `/data/wts.db` (w obrazie) | Ścieżka do pliku SQLite – w Dockerze nie zmieniaj        |
| `COOKIE_SECURE`  | `true` w produkcji      | Ustaw `false` tylko do testów po czystym `http://`          |

## 3. Uruchomienie

```bash
docker compose up -d --build
docker compose logs -f          # "Ready", migracje schematu wykonują się same przy starcie
curl http://127.0.0.1:3000/api/health   # {"status":"ok"}
```

Aktualizacja do nowej wersji:

```bash
git pull && docker compose up -d --build
```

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
scp data/wts.db vps:~/whats-the-score/import.db
ssh vps
cd ~/whats-the-score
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
