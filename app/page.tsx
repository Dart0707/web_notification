"use client";

import Link from "next/link";
import { useState } from "react";

type ApiResponse = {
  error?: string;
  message?: string;
  publicKey?: string;
  targets?: PushTarget[];
  sent?: number;
  expired?: number;
  failed?: number;
  failureStatusCodes?: Array<number | null>;
};

type PushTarget = {
  id: string;
  label: string;
};

function toPushTarget(value: unknown): PushTarget | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;

  return typeof record.id === "string" && typeof record.label === "string"
    ? { id: record.id, label: record.label }
    : null;
}

function toApiResponse(value: unknown): ApiResponse | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;

  return {
    error: typeof record.error === "string" ? record.error : undefined,
    message: typeof record.message === "string" ? record.message : undefined,
    publicKey:
      typeof record.publicKey === "string" ? record.publicKey : undefined,
    targets: Array.isArray(record.targets)
      ? record.targets
          .map(toPushTarget)
          .filter((target): target is PushTarget => target !== null)
      : undefined,
    sent: typeof record.sent === "number" ? record.sent : undefined,
    expired: typeof record.expired === "number" ? record.expired : undefined,
    failed: typeof record.failed === "number" ? record.failed : undefined,
    failureStatusCodes: Array.isArray(record.failureStatusCodes)
      ? record.failureStatusCodes.filter(
          (code): code is number | null =>
            code === null || typeof code === "number",
        )
      : undefined,
  };
}

function decodeVapidKey(value: string): ArrayBuffer {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const decoded = window.atob(
    (value + padding).replace(/-/g, "+").replace(/_/g, "/"),
  );
  const bytes = new Uint8Array(decoded.length);

  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }

  return bytes.buffer;
}

async function readResponse(response: Response): Promise<ApiResponse> {
  const text = await response.text();
  let data: ApiResponse | null = null;

  if (text) {
    try {
      data = toApiResponse(JSON.parse(text));
    } catch {
      if (!response.ok) {
        throw new Error(
          `Push API returned HTTP ${response.status} with a non-JSON response.`,
        );
      }

      throw new Error("Push API returned an invalid JSON response.");
    }
  }

  if (!response.ok) {
    const statusCodes = data?.failureStatusCodes
      ?.map((code) => (code === null ? "unknown" : String(code)))
      .join(", ");
    const providerDetail = statusCodes
      ? ` Push service status code(s): ${statusCodes}.`
      : "";

    throw new Error(
      `${data?.error ?? `Push API returned HTTP ${response.status}.`}${providerDetail}`,
    );
  }

  if (!data) {
    throw new Error("Push API returned an empty or invalid response.");
  }

  return data;
}

export default function Home() {
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | "">("");
  const [apiKey, setApiKey] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isLoadingTargets, setIsLoadingTargets] = useState(false);
  const [targets, setTargets] = useState<PushTarget[]>([]);
  const [targetsLoadedForKey, setTargetsLoadedForKey] = useState("");
  const [targetId, setTargetId] = useState("all");
  const [notificationMessage, setNotificationMessage] = useState("");
  const [sendMessage, setSendMessage] = useState("");
  const [sendMessageForm, setSendMessageForm] = useState<
    "default" | "targeted" | ""
  >("");
  const [sendMessageType, setSendMessageType] = useState<
    "success" | "error" | ""
  >("");

  function updateApiKey(value: string) {
    setApiKey(value);
    setTargets([]);
    setTargetsLoadedForKey("");
    setTargetId("all");
    setSendMessage("");
    setSendMessageForm("");
    setSendMessageType("");
  }

  async function enableNotifications() {
    setMessage("");
    setMessageType("");
    setIsBusy(true);

    try {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        throw new Error(
          "This browser does not support web push. Try the latest Safari or Chrome.",
        );
      }

      if (!window.isSecureContext) {
        throw new Error("Push notifications require HTTPS.");
      }

      if (Notification.permission === "denied") {
        throw new Error(
          "Notifications are blocked for this site. Allow them in your browser or device settings, then try again.",
        );
      }

      const permission =
        Notification.permission === "granted"
          ? "granted"
          : await Notification.requestPermission();

      if (permission !== "granted") {
        throw new Error("Allow notifications to receive a push test.");
      }

      const keyResponse = await fetch("/api/push/public-key", {
        cache: "no-store",
      });
      const { publicKey } = await readResponse(keyResponse);
      if (!publicKey) {
        throw new Error("The server response did not include a VAPID public key.");
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      const existingSubscription =
        await registration.pushManager.getSubscription();
      const subscription =
        existingSubscription ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(publicKey),
        }));

      const subscribeResponse = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription),
      });
      const result = await readResponse(subscribeResponse);

      setMessage(
        result.message ??
          "You’re subscribed. A test notification has been sent to this device.",
      );
      setMessageType("success");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while enabling notifications.",
      );
      setMessageType("error");
    } finally {
      setIsBusy(false);
    }
  }

  async function loadTargets() {
    const trimmedApiKey = apiKey.trim();
    if (
      !trimmedApiKey ||
      isLoadingTargets ||
      targetsLoadedForKey === trimmedApiKey
    ) {
      return;
    }

    setSendMessage("");
    setSendMessageForm("targeted");
    setSendMessageType("");
    setIsLoadingTargets(true);

    try {
      const response = await fetch("/api/push/targets", {
        headers: { Authorization: `Bearer ${trimmedApiKey}` },
        cache: "no-store",
      });
      const result = await readResponse(response);
      const availableTargets = result.targets ?? [];

      setTargets(availableTargets);
      setTargetsLoadedForKey(trimmedApiKey);
      setTargetId("all");
      setSendMessage(
        availableTargets.length
          ? `Loaded ${availableTargets.length} subscribed device${availableTargets.length === 1 ? "" : "s"}.`
          : "No subscribed devices are available yet.",
      );
      setSendMessageType(availableTargets.length ? "success" : "error");
    } catch (error) {
      setSendMessage(
        error instanceof Error
          ? error.message
          : "Could not load subscribed devices.",
      );
      setSendMessageType("error");
    } finally {
      setIsLoadingTargets(false);
    }
  }

  async function sendTestNotification(
    event: React.FormEvent<HTMLFormElement>,
    body = "This notification was sent from your laptop.",
    selectedTargetId?: string,
  ) {
    event.preventDefault();
    setSendMessage("");
    setSendMessageForm(selectedTargetId === undefined ? "default" : "targeted");
    setSendMessageType("");
    setIsSending(true);

    try {
      const response = await fetch("/api/push/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Push Lab test",
          body,
          url: "/",
          ...(selectedTargetId && selectedTargetId !== "all"
            ? { targetId: selectedTargetId }
            : {}),
        }),
      });
      const result = await readResponse(response);
      const sent = result.sent ?? 0;

      setSendMessage(
        `Push accepted for ${sent} subscribed device${sent === 1 ? "" : "s"}.`,
      );
      setSendMessageType("success");
    } catch (error) {
      setSendMessage(
        error instanceof Error
          ? error.message
          : "Could not send the test notification.",
      );
      setSendMessageType("error");
    } finally {
      setIsSending(false);
    }
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Push Lab home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.7"
              />
            </svg>
          </span>
          <span>push<span className="brand-light">lab</span></span>
        </Link>
        <span className="topbar-label">
          <span className="live-dot" />
          WEB PUSH TEST
        </span>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-line" />
            YOUR DEVICE, CONNECTED
          </p>
          <h1>
            A little ping,
            <br />
            <span>wherever you are.</span>
          </h1>
          <p className="intro">
            Turn on notifications and we’ll send a test ping to this device.
            Push works even when you’ve closed the app.
          </p>

          <aside className="install-note">
            <span className="install-icon" aria-hidden="true">i</span>
            <p>
              <strong>On iPhone?</strong> First add this site to your Home
              Screen using Safari’s Share menu, then open it from there.
              iPhone web push requires iOS 16.4 or later.
            </p>
          </aside>

          <button
            className="enable-button"
            type="button"
            onClick={enableNotifications}
            disabled={isBusy}
          >
            <span>{isBusy ? "Setting things up…" : "Enable notifications"}</span>
            {!isBusy && (
              <span className="button-arrow" aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none">
                  <path
                    d="M4.5 10h11m-4.5-4.5 4.5 4.5-4.5 4.5"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.6"
                  />
                </svg>
              </span>
            )}
          </button>

          <div className="trust-row">
            <span className="lock-icon" aria-hidden="true">
              <svg viewBox="0 0 16 16" fill="none">
                <rect
                  x="3.25"
                  y="7"
                  width="9.5"
                  height="7"
                  rx="1.5"
                  stroke="currentColor"
                  strokeWidth="1.3"
                />
                <path
                  d="M5.5 7V4.75a2.5 2.5 0 0 1 5 0V7"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeWidth="1.3"
                />
              </svg>
            </span>
            Subscription stored securely · Sent only when triggered
          </div>

          {message && (
            <p
              className={`feedback feedback-${messageType}`}
              role={messageType === "error" ? "alert" : "status"}
            >
              <span aria-hidden="true">
                {messageType === "success" ? "✓" : "!"}
              </span>
              {message}
            </p>
          )}
        </div>

        <div className="visual" aria-hidden="true">
          <div className="visual-orbit orbit-outer" />
          <div className="visual-orbit orbit-inner" />
          <div className="visual-center">
            <svg viewBox="0 0 96 96" fill="none">
              <path
                d="M70 38a22 22 0 0 0-44 0c0 25-10 25-10 32h64c0-7-10-7-10-32Z"
                fill="url(#bell-fill)"
                stroke="#f8f6f1"
                strokeWidth="2"
              />
              <path
                d="M41 78a7 7 0 0 0 14 0"
                stroke="#f8f6f1"
                strokeLinecap="round"
                strokeWidth="2"
              />
              <circle cx="72" cy="24" r="7" fill="#df7554" />
              <circle cx="72" cy="24" r="3" fill="#fffaf4" />
              <defs>
                <linearGradient
                  id="bell-fill"
                  x1="20"
                  x2="76"
                  y1="20"
                  y2="80"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor="#e9b18f" />
                  <stop offset="1" stopColor="#ba644e" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="signal signal-one" />
          <div className="signal signal-two" />
          <div className="signal signal-three" />
          <div className="visual-caption">
            <span className="caption-dot" />
            <span>READY WHEN YOU ARE</span>
          </div>
        </div>
      </section>

      <section className="steps" aria-label="How it works">
        <article className="step">
          <span className="step-number">01</span>
          <div>
            <h2>Allow</h2>
            <p>Give this device permission to show notifications.</p>
          </div>
        </article>
        <span className="step-divider" aria-hidden="true" />
        <article className="step">
          <span className="step-number">02</span>
          <div>
            <h2>Subscribe</h2>
            <p>Your device registers securely with the push service.</p>
          </div>
        </article>
        <span className="step-divider" aria-hidden="true" />
        <article className="step">
          <span className="step-number">03</span>
          <div>
            <h2>Get pinged</h2>
            <p>Notifications arrive, even with the app closed.</p>
          </div>
        </article>
      </section>

      <section className="remote-send" aria-labelledby="remote-send-title">
        <div className="remote-send-copy">
          <p className="eyebrow">
            <span className="eyebrow-line" />
            REMOTE TEST
          </p>
          <h2 id="remote-send-title">Send a ping to your phone.</h2>
          <p>
            Subscribe your phone first. Then send a test here—even while the
            phone app is closed.
          </p>
        </div>
        <form className="remote-send-form" onSubmit={sendTestNotification}>
          <label className="api-key-label" htmlFor="push-api-key">
            PUSH API KEY
          </label>
          <input
            autoComplete="off"
            className="api-key-input"
            disabled={isLoadingTargets}
            id="push-api-key"
            name="push-api-key"
            onChange={(event) => updateApiKey(event.target.value)}
            placeholder="Enter your PUSH_API_KEY"
            spellCheck={false}
            type="password"
            value={apiKey}
          />
          <button
            className="send-button"
            type="submit"
            disabled={!apiKey.trim() || isSending}
          >
            {isSending ? "Sending…" : "Send test notification"}
          </button>

          <p className="key-note">
            The key stays in this page’s memory and is cleared when you leave.
          </p>
          {sendMessage && sendMessageForm === "default" && (
            <p
              className={`feedback feedback-${sendMessageType}`}
              role={sendMessageType === "error" ? "alert" : "status"}
            >
              <span aria-hidden="true">
                {sendMessageType === "success" ? "✓" : "!"}
              </span>
              {sendMessage}
            </p>
          )}
        </form>

        <form
          className="remote-send-form"
          onSubmit={(event) =>
            sendTestNotification(event, notificationMessage, targetId)
          }
        >
          <label className="api-key-label" htmlFor="targeted-push-api-key">
            PUSH API KEY
          </label>
          <input
            autoComplete="off"
            className="api-key-input"
            disabled={isLoadingTargets}
            id="targeted-push-api-key"
            name="targeted-push-api-key"
            onChange={(event) => updateApiKey(event.target.value)}
            placeholder="Enter your PUSH_API_KEY"
            spellCheck={false}
            type="password"
            value={apiKey}
          />
          <label className="api-key-label" htmlFor="notification-message">
            NOTIFICATION MESSAGE
          </label>
          <input
            autoComplete="off"
            className="api-key-input notification-message-input"
            id="notification-message"
            maxLength={300}
            name="notification-message"
            onChange={(event) => setNotificationMessage(event.target.value)}
            placeholder="Write the message to send"
            required
            type="text"
            value={notificationMessage}
          />
          <label className="api-key-label" htmlFor="target-device">
            SEND TO
          </label>
          <select
            className="api-key-input target-select"
            id="target-device"
            name="target-device"
            onFocus={loadTargets}
            onChange={(event) => setTargetId(event.target.value)}
            disabled={!apiKey.trim() || isLoadingTargets}
            value={targetId}
          >
            <option value="all">
              {isLoadingTargets
                ? "Loading subscribed devices…"
                : "All subscribed devices"}
            </option>
            {targets.map((target) => (
              <option key={target.id} value={target.id}>
                {target.label}
              </option>
            ))}
          </select>
          <button
            className="send-button"
            type="submit"
            disabled={
              !apiKey.trim() ||
              !notificationMessage.trim() ||
              notificationMessage.length > 300 ||
              isSending ||
              isLoadingTargets
            }
          >
            {isSending ? "Sending…" : "Send notification"}
          </button>

          <p className="key-note">
            The key stays in this page’s memory and is cleared when you leave.
          </p>
          {sendMessage && sendMessageForm === "targeted" && (
            <p
              className={`feedback feedback-${sendMessageType}`}
              role={sendMessageType === "error" ? "alert" : "status"}
            >
              <span aria-hidden="true">
                {sendMessageType === "success" ? "✓" : "!"}
              </span>
              {sendMessage}
            </p>
          )}
        </form>
      </section>

      <footer className="footer">
        <span>MADE FOR THE MOMENT YOU NEED A PING.</span>
        <span className="footer-right">PUSH LAB <span>©</span> 2026</span>
      </footer>
    </main>
  );
}
