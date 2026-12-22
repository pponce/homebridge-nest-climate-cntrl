# Account setup

Open **Homebridge → Plugins → Nest Climate Cntrl → Settings → Account**. Add the account that owns your devices. Multiple accounts are supported.

## Google account: issue token and cookie

Choose **Google → Issue token and cookie**.

Using Safari's Web Inspector:

1. Open a private window, enable the Develop menu in Safari settings and open **Develop → Show Web Inspector → Network**.
2. Enable **Preserve Log/Requests**, then sign in with Google at [home.nest.com](https://home.nest.com).
3. Find the `iframerpc` request whose URL contains `issueToken`.
4. Copy the full request URL into **Issue token**, and its **Cookie** request header into **Cookie**.
5. Save and restart the plugin's bridge. Do not sign out of that Nest session; doing so can invalidate the credentials.

These are unofficial account credentials and may expire or be revoked. Re-capture them if Google rejects them.

## Google account: existing legacy refresh token

Choose **Google → Existing legacy refresh token**, then paste your compatible token. A JSON credential containing `refresh_token` is also accepted.

This option is for credentials already issued by compatible legacy Nest sign-in tools. The plugin cannot generate new legacy tokens or restore revoked ones. It does not silently fall back to cookie authentication.

## Legacy Nest account

Choose **Nest** and enter your access token. Sign in with Nest at [home.nest.com](https://home.nest.com), then open [home.nest.com/session](https://home.nest.com/session) and copy the top-level `access_token` value. Do not sign out afterward.

Device availability depends on the account and backend; the climate features use devices reported by the Nest/Google connection.

## Connection checks

After saving changed credentials, restart the plugin’s bridge. Open **Settings → Account connections** in the climate dashboard. **Authorized** confirms the sign-in. **Receiving updates** indicates that the account has an active device stream.

Select **Reconnect** to retry the saved credentials for a disconnected account. Temporary failures retry automatically after 15 seconds, 30 seconds and one minute. Repeated HTTP client errors increase the wait to five minutes and then 15 minutes. The dashboard displays the next attempt. A Google HTTP 400, 401 or 403 response alone is eligible for recovery. An explicit rejection such as `invalid_grant`, `invalid_client` or `USER_LOGGED_OUT`, a malformed URL or a rejected legacy Nest access token requires attention. Check the saved sign-in method and account details if the error persists.

Look in the Homebridge log for the failed step and error code. The plugin records the first failure, changes in the error and successful recovery. Repeated identical failures appear at debug level.

Treat cookies, access tokens and refresh tokens as passwords. Do not include them in issues, screenshots or shared configuration. No Google SDM/Device Access project is needed.
