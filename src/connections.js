// Modified by pponce for Nest Climate Cntrl; derived from Nest Accfactory. See NOTICE.
// Connections
// Part of homebridge-nest-accfactory
//
// Manages account-level Nest/Google connection state.
//
// Provides a centralised registry for configured account connections,
// authentication state, timers and gRPC transports
// and connection lifecycle state.
//
// Responsibilities:
// - Build runtime connection entries from processed configuration
// - Perform account authorisation and token refresh
// - Manage reconnect and retry behaviour
// - Store and manage connection state by UUID
// - Track authorisation status
// - Create and manage gRPC transports
// - Handle connection cleanup and shutdown
// - Release transports and clear timers safely
//
// Notes:
// - Connections are stored internally using a Map keyed by UUID
// - fromConfig() creates runtime connection entries from processed config data
// - runtime cleanup releases transient connection resources but keeps scheduled lifecycle timers intact
// - shutdown() fully cleans up all connections and clears the registry
//
// Code version 2026.12.29
// Mark Hulskamp
'use strict';

// Define nodejs module requirements
import crypto from 'node:crypto';
import path from 'node:path';
import { setTimeout, clearTimeout } from 'node:timers';
import { URL } from 'node:url';

// Import our modules
import GrpcTransport from './grpctransport.js';
import { exchangeGoogleRefreshToken } from './auth.js';
import { fetchWrapper } from './fetchWrapper.js';

// Define constants
import { ACCOUNT_TYPE, USER_AGENT, __dirname } from './consts.js';

const CONNECTION_RETRY_INITIAL = 15000; // First retry delay after auth/refresh failure
const CONNECTION_RETRY_MAX = 60000; // Maximum retry delay after repeated failures
const CONNECTION_REFRESH_FALLBACK = 3600; // Fallback refresh delay in seconds when endpoint expiry is unavailable

// Only known codes may leave the authentication boundary. The HTTP wrapper can
// include request URLs and provider responses in its errors, including credentials.
const REJECTED = ['USER_LOGGED_OUT', 'invalid_grant', 'invalid_client', 'ERR_INVALID_URL'];
const KNOWN_ERRORS = [
  ...REJECTED, 'temporarily_unavailable', 'server_error', 'EAI_AGAIN', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'MISSING_OAUTH_TOKEN', 'MISSING_JWT', 'INVALID_SESSION',
];

function failureCode(error) {
  let code = error?.code ?? error?.cause?.code;
  const status = error?.status ?? code;
  // OAuth errors can arrive in the body of an HTTP 400 instead of a successful response.
  if (typeof error?.body === 'string' && error.body.length < 16384) {
    try {
      const detail = JSON.parse(error.body)?.error;
      if (KNOWN_ERRORS.includes(detail)) {
        return detail;
      }
    } catch {
      // Use the HTTP status for non-JSON errors.
    }
  }
  if (KNOWN_ERRORS.includes(code)) {
    return code;
  }
  if (Number.isInteger(status) && status >= 400 && status <= 599) {
    return 'HTTP ' + status;
  }
  return error?.name === 'TimeoutError' ? 'TIMEOUT' : 'AUTH_REQUEST_FAILED';
}

export default class Connections {
  // Internal connection registry
  #connections = new Map();
  #config = {};
  #log = undefined;
  #onAuthorised = undefined;
  #onInvalidated;
  #onRefreshFailed;

  constructor(options = {}) {
    if (options !== null && typeof options === 'object') {
      this.#config = options?.config ?? {};
      this.#log = options?.log;
      this.#onInvalidated = options.onInvalidated;
      this.#onRefreshFailed = options.onRefreshFailed;
      this.#onAuthorised = typeof options?.onAuthorised === 'function' ? options.onAuthorised : undefined;
    }
  }

  static fromConfig(config = {}, options = {}) {
    let manager = new Connections({
      ...options,
      config,
    });

    // Configuration has already been normalised by the caller; this step creates
    // runtime state entries with UUIDs, endpoint hosts, timers, and waiters.
    for (let account of config.accounts || []) {
      let entry = undefined;

      if (account?.exclude === true) {
        options?.log?.warn?.('Account "%s" is ignored due to it being marked as excluded', account?.name);
        continue;
      }

      // Skip invalid account records. Validation should already have happened,
      // but this keeps the runtime builder tolerant of partial input.
      if (typeof account?.name !== 'string' || account.name.trim() === '') {
        continue;
      }

      let accountName = account.name.trim();
      let fieldTest = account?.fieldTest === true;
      let baseEntry = {
        name: accountName,
        authorised: false,
        allowRetry: undefined,
        fieldTest,

        timer: undefined,
        connecting: false,
        refreshFailed: false,
        retryDelay: CONNECTION_RETRY_INITIAL,
        refreshDelay: CONNECTION_REFRESH_FALLBACK * 1000,
        subscribeTimer: undefined,
        observeTimer: undefined,

        grpcTransport: undefined,

        referer: fieldTest === true ? 'home.ft.nest.com' : 'home.nest.com',
        restAPIHost: fieldTest === true ? 'home.ft.nest.com' : 'home.nest.com',
        grpcEndpointHost: fieldTest === true ? 'apigw.ft.nest.com' : 'apigw.production.nest.com',
        protobufAPIHost: fieldTest === true ? 'grpc-web.ft.nest.com' : 'grpc-web.production.nest.com',
      };

      // Nest accounts authenticate from a long-lived access token.
      if (account.type === 'nest' && typeof account.access_token === 'string' && account.access_token.trim() !== '') {
        entry = {
          ...baseEntry,
          type: ACCOUNT_TYPE.NEST,
          access_token: account.access_token.trim(),
        };
      }

      // Google accounts authenticate from either issueToken/cookie or a
      // compatible refresh token issued by the historical Nest iOS client.
      let googleAuthMethod = account.authMethod === 'refreshToken' ? 'refreshToken' : 'issueTokenCookie';
      if (
        account.type === 'google' &&
        ((googleAuthMethod === 'refreshToken' && typeof account.refreshToken === 'string' && account.refreshToken.trim() !== '') ||
          (googleAuthMethod === 'issueTokenCookie' &&
            typeof account.issueToken === 'string' &&
            account.issueToken.trim() !== '' &&
            typeof account.cookie === 'string' &&
            account.cookie.trim() !== ''))
      ) {
        entry = {
          ...baseEntry,
          type: ACCOUNT_TYPE.GOOGLE,
          authMethod: googleAuthMethod,
          issueToken: account.issueToken?.trim?.(),
          cookie: account.cookie?.trim?.(),
          refreshToken: account.refreshToken?.trim?.(),
          userAgent: USER_AGENT,
        };
      }

      if (entry !== undefined) {
        manager.#connections.set(crypto.randomUUID(), entry);
      }
    }

    return manager;
  }

  async connect(uuid) {
    let connection = this.#connections.get(uuid);

    // Ignore unknown connection IDs; callers can safely request reconnects
    // against entries that may have been removed during shutdown.
    if (typeof connection !== 'object' || connection === null) {
      return;
    }

    let isRetry = connection.allowRetry === true;
    let accountLabel =
      connection.type === ACCOUNT_TYPE.GOOGLE
        ? connection.authMethod === 'refreshToken'
          ? 'Google refresh-token'
          : 'Google issueToken/cookie'
        : 'Nest access-token';

    if (connection.authorised === true) {
      this.#log?.debug?.('Performing periodic token refresh using %s credentials for connection "%s"', accountLabel, connection.name);
    } else {
      // First authorisation is user-visible; retries are debug-only.
      this.#log?.[isRetry === true ? 'debug' : 'info']?.(
        'Performing authorisation for connection "%s" using %s credentials%s',
        connection.name,
        accountLabel,
        connection.fieldTest === true ? ' with field test endpoints' : '',
      );
    }

    if (connection.type === ACCOUNT_TYPE.GOOGLE) {
      await this.#connectGoogle(uuid, isRetry, accountLabel);
      return;
    }

    if (connection.type === ACCOUNT_TYPE.NEST) {
      await this.#connectNest(uuid, isRetry, accountLabel);
    }
  }

  start(uuid) {
    let connection = this.#connections.get(uuid);

    if (connection === undefined) {
      return false;
    }

    // Start the lifecycle immediately. The scheduler will choose refresh or
    // retry timing after each attempt.
    this.#run(uuid);

    return true;
  }

  reconnect(uuid) {
    const connection = this.#connections.get(uuid);
    if (!connection || connection.connecting || Date.now() < connection.manualRetryAt ||
      (connection.authorised && connection.climateObserving && !connection.authFailure)) {
      return false;
    }
    clearTimeout(connection.timer);
    connection.manualRetryAt = Date.now() + CONNECTION_RETRY_INITIAL;
    connection.allowRetry = true;
    connection.retryDelay = CONNECTION_RETRY_INITIAL;
    void this.#run(uuid);
    return true;
  }

  markUnauthorised(uuid, reason = '') {
    let connection = this.#connections.get(uuid);

    if (connection === undefined) {
      return false;
    }

    const code = ['nest-api-401', 'nest-api-403', 'google-api-16'].includes(reason) ? reason : 'SESSION_ENDED';
    this.#recordFailure(uuid, 'Device updates', code, false, true);

    // Wake the lifecycle scheduler quickly instead of waiting for the old
    // refresh timer to fire.
    this.#run(uuid, CONNECTION_RETRY_INITIAL);

    return true;
  }

  async #run(uuid, delay = 0) {
    let connection = this.#connections.get(uuid);
    let scheduleDelay = Math.max(0, Number(delay) || 0);

    if (connection === undefined || connection.allowRetry === false) {
      return false;
    }

    if (scheduleDelay > 0) {
      clearTimeout(connection.timer);
      connection.retryAt = connection.authFailure ? Date.now() + scheduleDelay : null;
      connection.timer = setTimeout(() => this.#run(uuid), scheduleDelay);
      return true;
    }

    if (connection.connecting === true) {
      return false;
    }

    connection.retryAt = null;
    connection.connecting = true;

    try {
      await this.connect(uuid);
    } catch (error) {
      this.#recordFailure(uuid, 'Account connection', failureCode(error), false, true);
    } finally {
      connection.connecting = false;
    }

    // Stop if this entry was removed/replaced while the attempt was running.
    if (this.#connections.get(uuid) !== connection || connection.allowRetry === false) {
      return;
    }

    if (connection.authorised === true && !connection.refreshFailed) {
      connection.retryDelay = CONNECTION_RETRY_INITIAL;
      this.#run(uuid, connection.refreshDelay);
      return true;
    }

    let retryDelay = Number.isFinite(Number(connection.retryDelay)) === true ? Number(connection.retryDelay) : CONNECTION_RETRY_INITIAL;

    // Space out repeated client errors without permanently abandoning a working Google account.
    if (connection.clientFailures >= 4) {
      retryDelay = connection.clientFailures === 4 ? 300000 : 900000;
    }
    connection.retryDelay = Math.min(retryDelay * 2, CONNECTION_RETRY_MAX);
    this.#run(uuid, retryDelay);
    return true;
  }

  async #connectGoogle(uuid, isRetry, accountLabel) {
    let connection = this.#connections.get(uuid);

    let stage = 'Google sign-in';
    try {
      // Acquire a Google OAuth access token from the configured auth method.
      let tokenData;

      if (connection.authMethod === 'refreshToken') {
        tokenData = await exchangeGoogleRefreshToken(connection, fetchWrapper);
      } else {
        let tokenResponse = await fetchWrapper('get', connection.issueToken, {
          timeout: 40000,
          headers: {
            Referer: 'https://accounts.google.com/',
            Cookie: connection.cookie,
            'User-Agent': USER_AGENT,
            'Sec-Fetch-Mode': 'cors',
            'Sec-Fetch-Site': 'same-origin',
            'X-Requested-With': 'XmlHttpRequest',
          },
        });

        tokenData = await tokenResponse.json();
      }

      if (typeof tokenData?.error === 'string') {
        throw Object.assign(new Error('Google sign-in failed'), { code: tokenData.error });
      }

      if ((tokenData?.access_token?.trim?.() ?? '') === '') {
        throw Object.assign(new Error('Missing Google token'), { code: 'MISSING_OAUTH_TOKEN' });
      }

      let oauthRefreshSeconds = Number(tokenData.expires_in) - 300;
      let googleRefreshSeconds = Number.isFinite(oauthRefreshSeconds) === true ? Math.min(Math.max(60, oauthRefreshSeconds), 3300) : 3300;

      // Convert the OAuth token into the JWT expected by the Nest session endpoint.
      stage = 'Google to Nest exchange';
      let jwtResponse = await fetchWrapper(
        'post',
        'https://nestauthproxyservice-pa.googleapis.com/v1/issue_jwt',
        {
          timeout: 40000,
          headers: {
            Referer: 'https://' + connection.referer,
            Origin: 'https://' + connection.referer,
            Authorization: tokenData.token_type + ' ' + tokenData.access_token,
            'User-Agent': USER_AGENT,
            'Content-Type': 'application/json',
            'Sec-Fetch-Mode': 'cors',
            'Sec-Fetch-Site': 'cross-site',
          },
        },
        {
          policy_id: 'authproxy-oauth-policy',
          google_oauth_access_token: tokenData.access_token,
          embed_google_oauth_access_token: true,
          expire_after: '3600s',
        },
      );

      let jwtData = await jwtResponse.json();

      if ((jwtData?.jwt?.trim?.() ?? '') === '') {
        throw Object.assign(new Error('Missing JWT'), { code: 'MISSING_JWT' });
      }

      stage = 'Nest session';
      let sessionData = await this.#fetchSession(connection, 'Basic ' + jwtData.jwt, jwtData.jwt);

      // Store authorised runtime state and schedule token refresh.
      await this.#applyAuthorisedConnection(
        uuid,
        sessionData,
        googleRefreshSeconds,
        isRetry === true
          ? 'Successfully performed token refresh using ' + accountLabel + ' credentials for connection "%s"'
          : 'Successfully authorised using ' + accountLabel + ' credentials for connection "%s"',
        isRetry,
      );
    } catch (error) {
      const code = failureCode(error);
      const rejected = REJECTED.includes(code);
      this.#recordFailure(uuid, stage, code, rejected, rejected || ['HTTP 400', 'HTTP 401', 'HTTP 403'].includes(code));
    }
  }

  async #connectNest(uuid, isRetry, accountLabel) {
    let connection = this.#connections.get(uuid);

    try {
      let sessionData = await this.#fetchSession(connection, 'Basic ' + connection.access_token);

      // Store authorised runtime state and schedule token refresh.
      await this.#applyAuthorisedConnection(
        uuid,
        sessionData,
        3600 * 24,
        isRetry === true
          ? 'Successfully performed token refresh using ' + accountLabel + ' credentials for connection "%s"'
          : 'Successfully authorised using ' + accountLabel + ' credentials for connection "%s"',
        isRetry,
      );
    } catch (error) {
      const code = failureCode(error);
      const rejected = REJECTED.includes(code) || ['HTTP 401', 'HTTP 403'].includes(code);
      this.#recordFailure(uuid, 'Nest session', code, rejected, rejected);
    }
  }

  async #fetchSession(connection, authorization, googleJwt) {
    // Both Google and legacy Nest auth flows finish by asking the Nest session
    // endpoint for the access token and service URLs used by runtime APIs.
    let response = await fetchWrapper('get', new URL('/session', 'https://' + connection.restAPIHost).href, {
      timeout: 40000,
      headers: {
        Referer: 'https://' + connection.referer,
        Origin: 'https://' + connection.referer,
        Authorization: authorization,
        ...(typeof googleJwt === 'string'
          ? { Cookie: 'G_ENABLED_IDPS=google; eu_cookie_accepted=1; viewer-volume=0.5; cztoken=' + googleJwt }
          : {}),
        'User-Agent': USER_AGENT,
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
      },
    });

    let data = await response.json();

    // Without an access token the connection cannot subscribe, observe, or make
    // authenticated data requests, so fail this auth attempt clearly.
    if (
      (data?.access_token?.trim?.() ?? '') === '' ||
      (data?.userid?.trim?.() ?? '') === '' ||
      (data?.urls?.transport_url?.trim?.() ?? '') === ''
    ) {
      throw Object.assign(new Error('Invalid Nest session'), { code: 'INVALID_SESSION' });
    }

    return data;
  }

  async #applyAuthorisedConnection(uuid, sessionData, refreshSeconds, successMessage, isRetry) {
    let connection = this.#connections.get(uuid);
    let refreshSecondsSafe =
      Number.isFinite(Number(refreshSeconds)) === true ? Math.max(60, Number(refreshSeconds)) : CONNECTION_REFRESH_FALLBACK;
    let wasAuthorised = connection?.authorised === true;

    if (connection === undefined) {
      return;
    }

    if (connection.authFailure) {
      this.#log?.success?.('Account authorization restored for "%s". Waiting for device updates.', connection.name);
    } else {
      this.#log?.[isRetry === true ? 'debug' : 'success']?.(successMessage, connection.name);
    }

    // Drop old transports before installing the refreshed session.
    this.#cleanupRuntime(uuid);

    // Mutate the live connection object so callers holding a reference see
    // refreshed tokens/transports without needing a registry replacement.
    Object.assign(connection, {
      authorised: true,
      allowRetry: true,
      authFailure: null,
      retryAt: null,
      clientFailures: 0,
      userID: sessionData.userid,
      transport_url: sessionData?.urls?.transport_url,
      weather_url: sessionData?.urls?.weather_url,
      token: sessionData.access_token,
      grpcTransport:
        this.#config?.options?.useGoogleAPI === true
          ? new GrpcTransport({
              log: this.#log,
              protoPath: path.join(__dirname, 'protobuf/root.proto'),
              endpointHost: 'https://' + connection.grpcEndpointHost,
              uuid,
              userAgent: USER_AGENT,
              getAuthHeader: () => {
                let token = this.#connections.get(uuid)?.token;
                return typeof token === 'string' && token.trim() !== '' ? 'Basic ' + token : '';
              },
            })
          : undefined,
      refreshDelay: refreshSecondsSafe * 1000,
      retryDelay: CONNECTION_RETRY_INITIAL,
      refreshFailed: false,
    });

    if (typeof this.#onAuthorised !== 'function') {
      return;
    }

    try {
      // The manager owns auth state only. Device updates and data-ingestion
      // startup stay with the callback owner.
      await this.#onAuthorised(uuid, connection, { wasAuthorised, isRetry });
    } catch (error) {
      this.#log?.debug?.('Authorised connection callback failed for connection "%s": %s', connection.name, failureCode(error));
    }
  }

  #recordFailure(uuid, stage, code, requiresAction, disconnect) {
    const connection = this.#connections.get(uuid);
    if (!connection) {
      return;
    }

    const previous = connection.authFailure;
    connection.authFailure = { stage, code, requiresAction, at: Date.now() };
    connection.clientFailures = /^HTTP 4/.test(code) ? (connection.clientFailures ?? 0) + 1 : 0;
    connection.allowRetry = !requiresAction;
    connection.refreshFailed = connection.authorised && !disconnect;
    if (!connection.refreshFailed) {
      connection.authorised = false;
      connection.climateObserving = false;
      connection.subscribeGeneration = (connection.subscribeGeneration ?? 0) + 1;
      clearTimeout(connection.subscribeTimer);
      clearTimeout(connection.observeTimer);
      this.#cleanupRuntime(uuid);
    }
    const repeat = previous?.code === code && previous.stage === stage;
    // A rejected manual sign-in also needs a visible error. Only deduplicate automatic retries.
    this.#log?.[repeat && !requiresAction ? 'debug' : 'error']?.(
      '%s failed for "%s" (%s). %s', stage, connection.name, code,
      requiresAction
        ? 'Automatic retries stopped. Device updates are unavailable for this account. Check account settings or select Reconnect.'
        : 'Automatic retry scheduled.',
    );
    if (connection.refreshFailed) {
      // The previous session may still deliver readings while we retry.
      this.#onRefreshFailed?.(uuid, connection);
    } else {
      this.#onInvalidated?.(uuid);
    }
  }

  get size() {
    return this.#connections.size;
  }

  get(uuid) {
    return this.#connections.get(uuid);
  }

  entries() {
    return this.#connections.entries();
  }

  #cleanupRuntime(uuid) {
    let connection = this.#connections.get(uuid);

    if (connection === undefined) {
      return;
    }

    // Runtime cleanup is used during re-auth paths. Keep lifecycle timers
    // intact; only release transient transport state.
    connection.grpcTransport?.release?.();
    connection.grpcTransport = undefined;

  }

  #cleanup(uuid) {
    let connection = this.#connections.get(uuid);

    if (connection === undefined) {
      return;
    }

    // Full cleanup is used for shutdown/delete and owns all scheduled work.
    clearTimeout(connection.timer);
    connection.timer = undefined;

    connection.connecting = false;

    clearTimeout(connection.subscribeTimer);
    connection.subscribeTimer = undefined;

    clearTimeout(connection.observeTimer);
    connection.observeTimer = undefined;

    this.#cleanupRuntime(uuid);
  }

  #clear() {
    // Snapshot keys first so cleanup remains safe if entries are mutated later.
    for (let uuid of Array.from(this.#connections.keys())) {
      this.#cleanup(uuid);
    }

    this.#connections.clear();
  }

  shutdown() {
    this.#clear();
  }
}

