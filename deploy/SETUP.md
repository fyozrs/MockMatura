# Hosting mockmatura on your own server

The app runs in Docker behind **Caddy**, which gets a free HTTPS certificate automatically.
Everything a server needs is in this repository: `Dockerfile`, `docker-compose.prod.yml`,
`deploy/Caddyfile` and `deploy/backup.sh`.

What you need: a small Ubuntu server (1–2 GB RAM), a domain, and an OpenAI API key.

---

## 1. Accounts (once)

1. **OpenAI** (platform.openai.com)
   - Create a **new** API key for the server.
   - Billing: turn **auto-recharge off**, and set a usage alert (e.g. at $4).
2. **Server**: from the GitHub Student Pack, claim the DigitalOcean (or Azure for Students) credit and
   create an **Ubuntu 24.04** server with 1–2 GB RAM. Note its IP address.
3. **Domain**: from the Student Pack (e.g. Namecheap), get a domain such as `mockmatura.me`.
   In its DNS settings add two **A records** pointing to the server's IP:
   - `@` → `SERVER_IP`
   - `www` → `SERVER_IP`

## 2. Prepare the server

Log in (`ssh root@SERVER_IP`), then:

```sh
# updates and a firewall that only lets in SSH and the website
apt update && apt upgrade -y
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

# Docker (official install script)
curl -fsSL https://get.docker.com | sh
```

## 3. Get the code

The repository is public, so the server can clone it directly:

```sh
git clone https://github.com/fyozrs/MockMatura.git
cd MockMatura
```

(If you make the repository private later, give the server a read-only **deploy key** instead:
`ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519`, add `~/.ssh/id_ed25519.pub` under
repository → Settings → Deploy keys, and clone with `git@github.com:fyozrs/MockMatura.git`.)

## 4. Settings

```sh
cp .env.example .env
nano .env
```

Fill in at least:

```
OPENAI_API_KEY=sk-...        # the new key from step 1
DOMAIN=mockmatura.me         # your domain, without https://
```

The daily AI limits (`AI_CHAT_PER_DAY`, `AI_GRADES_PER_DAY`, `AI_TOTAL_PER_DAY`) can stay as they are.
Delete the `REPORUN_` lines: they were only for the hackathon.

## 5. Start

```sh
docker compose -f docker-compose.prod.yml up -d --build
```

The first build takes a few minutes. Then open `https://YOUR_DOMAIN` — the certificate is
fetched on the first visit (the domain's DNS must already point to the server).
Check: `https://YOUR_DOMAIN/health` shows `ok`.

Useful commands:

```sh
docker compose -f docker-compose.prod.yml ps          # is everything running?
docker compose -f docker-compose.prod.yml logs -f web # the app's log (Ctrl+C to leave)
```

## 6. Daily backup

The database (accounts and results) is `.stack-data/app.db`. `deploy/backup.sh` copies it every day
and keeps the last 14 copies in `.stack-data/backups/`.

```sh
crontab -e
```

Add this line (adjust the path if the code is somewhere else than `/root/MockMatura`):

```
15 3 * * * /root/MockMatura/deploy/backup.sh >> /root/backup.log 2>&1
```

Test it once by hand: `./deploy/backup.sh`. Every few weeks, also copy a backup **off** the server,
from your own computer:

```sh
scp root@SERVER_IP:/root/MockMatura/.stack-data/backups/app-*.db .
```

## 7. Monitoring (optional, free)

Create a free monitor at uptimerobot.com for `https://YOUR_DOMAIN/health`:
it e-mails you when the site is down.

## 8. Updates

After new commits are pushed to GitHub:

```sh
cd ~/MockMatura
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

## Before inviting students

- Add a contact e-mail to the privacy page (`frontend/index.html`, section `privatnost`), push, update.
- Test with a few people, also on phones: register, solve an exam, write an essay, ask the chat.
- Watch the OpenAI usage for a few days.

## If something goes wrong

| Problem | Check |
|---|---|
| Browser says the certificate is invalid | DNS: does the domain point to the server? `docker compose -f docker-compose.prod.yml logs caddy` |
| Site shows "502" | the app isn't running: `docker compose -f docker-compose.prod.yml logs web` |
| Chat or grading says the request failed | the OpenAI key, or credit used up (platform.openai.com → Usage) |
| "Го искористи денешниот лимит" | the daily limit: raise it in `.env`, then run the start command again |
