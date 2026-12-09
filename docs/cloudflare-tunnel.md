# Deploy Trailhead through Cloudflare Tunnel

These steps assume your domain is active in Cloudflare and your existing tunnel runs `cloudflared` directly on the same server as Trailhead. Public HTTPS terminates at Cloudflare. The tunnel forwards traffic to Trailhead's HTTP listener on the server's loopback interface, and Trailhead sets the `Secure` flag on session cookies.

## Start Trailhead on your server

1. On the server, check out the branch containing Trailhead and confirm `node --version` reports Node.js 22.22.1 or newer in the 22 series, or Node.js 24 or later. Run these commands from the checkout root.
2. Create the private configuration file.

   ```sh
   umask 077
   cp -n .env.tunnel.example .env.tunnel
   chmod 600 .env.tunnel
   ```

3. Edit `.env.tunnel`. Keep `HOST=127.0.0.1`, `DEMO_MODE=0`, and `SECURE_COOKIES=1`. Set `DATA_DIR` to a persistent absolute path writable by the account running Trailhead. Run `openssl rand -hex 32` separately for the data key and the administrator invitation code. Paste the two distinct values into their respective fields. Keep the data key backed up separately from the database. Keep the administrator invitation code private. Create counselor accounts in the app after signing in as an administrator.
4. Start the server and verify its origin endpoint in a second terminal.

   ```sh
   npm run start:tunnel
   curl --fail http://127.0.0.1:3000/api/health
   ```

   Expect `{"ok":true}`. For continuous operation, configure your server's service manager to run `npm run start:tunnel` as your app account with the checkout as its working directory.

## Route the Cloudflare hostname

1. In the Cloudflare Zero Trust dashboard, open **Networks → Connectors → Cloudflare Tunnels** and select your existing tunnel.
2. Under **Published application routes**, add a route. Use a hostname such as `trailhead.example.com`, leave the path blank, choose service type **HTTP**, and set the origin to `127.0.0.1:3000`. Save the route. Cloudflare should create the corresponding DNS record for a dashboard-managed tunnel.
3. If you manage your tunnel with a local YAML file, add an ingress rule for your hostname with service `http://127.0.0.1:3000` above the catch-all rule. Run `cloudflared tunnel ingress validate`, add the hostname with `cloudflared tunnel route dns <tunnel-name> trailhead.example.com`, and restart the connector service using your server's service manager.
4. In the domain's Cloudflare dashboard, check that **SSL/TLS → Edge Certificates** shows an active certificate covering the hostname. A direct subdomain such as `trailhead.example.com` is normally covered by Universal SSL. If you want HTTP visits to redirect, use an existing HTTPS redirect or add a Cloudflare Redirect Rule matching HTTP requests to the Trailhead hostname. Preserve the path and query string.

If `cloudflared` runs in a container, its loopback belongs to that container. Use host networking where supported, or place Trailhead and the connector on a shared private container network and point the tunnel at Trailhead's service name and port. For the shared-network setup, bind Trailhead to `0.0.0.0` inside its own container and keep its port private to that network.

## Verify the public site

Open `https://trailhead.example.com` and confirm the browser trusts the certificate. Test the public health endpoint and sign in through the HTTPS URL.

```sh
curl --fail https://trailhead.example.com/api/health
```

A Cloudflare **502** generally means the connector reached Cloudflare but could not reach the origin. Recheck the local health command and confirm the origin address is reachable from where `cloudflared` runs.
