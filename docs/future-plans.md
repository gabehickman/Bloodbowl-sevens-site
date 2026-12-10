# Future plans

## Move hosting to Fly.io (both sites)

Decided: leave Render and run both sites on Fly.io, in the `iad` region (Ashburn, Virginia, closest to the US East Coast).

**This league site:** ready to go. `fly.toml` and the step-by-step guide are in the README under "Deploying to Fly.io". Expected cost: a few dollars a month. Remember `fly deploy --ha=false` on the first deploy, and register yourself first (the first coach becomes the commissioner).

**The other site (currently on Render, `….onrender.com`):** to do.
- Information needed before starting: what it is built with (static, Node, Python…), whether it uses a database (a Render Postgres database or a file on its disk), and its GitHub repository.
- It will get a new address, `https://<app-name>.fly.dev`; the `onrender.com` address stops working when the Render service is deleted.
- Recommended: buy one domain (about $10–15 a year) for both sites, e.g. `yourdomain.com` and `league.yourdomain.com`. The addresses then never change, even if the hosting does.
- Move with no downtime: add the domain to the Render site first, set up and test the Fly copy, point the domain at Fly (`fly certs add …`), then delete the Render service.
- If it uses a Render Postgres database, that moves too (to Fly's Postgres, or exported and imported); this is the only step that needs care.
