#!/bin/sh
# Daily copy of the database (accounts, results). Keeps the 14 newest copies in .stack-data/backups/.
# Run from cron, e.g. (crontab -e):
#   15 3 * * *  /home/USER/probna-matura/deploy/backup.sh >> /home/USER/backup.log 2>&1
set -e
cd "$(dirname "$0")/.."
docker compose -f docker-compose.prod.yml exec -T web node -e '
  const fs = require("fs");
  const dir = "/app/.stack-data/backups";
  const name = `app-${new Date().toISOString().slice(0, 10)}.db`;
  fs.mkdirSync(dir, { recursive: true });
  require("better-sqlite3")("/app/.stack-data/app.db")
    .backup(`${dir}/${name}`)
    .then(() => {
      const old = fs.readdirSync(dir).filter((f) => /^app-.*\.db$/.test(f)).sort().reverse().slice(14);
      old.forEach((f) => fs.rmSync(`${dir}/${f}`));
      console.log(`${new Date().toISOString()} backup ${name} done, ${old.length} old copies removed`);
    })
    .catch((e) => { console.error(e); process.exit(1); });
'
