"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "../lib/account-model";
import { Icon } from "./Icon";

type Mode = "login" | "register" | "forgot";
const AUTH_EVENT = "datapaper-account-change";

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

function passwordStrength(value: string): { score: number; label: string } {
  if (!value) return { score: 0, label: "" };
  let score = 0;
  if (value.length >= 8) score++;
  if (value.length >= 12) score++;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
  if (/\d/.test(value) && /[^a-zA-Z0-9]/.test(value)) score++;
  if (score <= 1) return { score: 1, label: "较弱（建议增加长度或混合字符）" };
  if (score === 2) return { score: 2, label: "中等" };
  return { score: 3, label: "较强" };
}

function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {visible ? (
        <>
          <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C7 20 2.73 16.11 1 12c.73-1.74 1.85-3.32 3.24-4.63" />
          <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c5 0 9.27 3.89 11 8a11.08 11.08 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <path d="M1 1l22 22" />
        </>
      ) : (
        <>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

export function AuthPageView({ mode }: { mode: Mode }) {
  const router = useRouter();
  const csrf = useRef("");
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable">("loading");
  const [user, setUser] = useState<User | null>(null);
  const [nextPath, setNextPath] = useState("/");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [researchField, setResearchField] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [resetStep, setResetStep] = useState<"request" | "verify" | "done">("request");
  const [devCode, setDevCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      setNextPath(safeNextPath(params.get("next")));
      const prefillEmail = params.get("email");
      if (prefillEmail) setEmail(prefillEmail);
    });
    return () => {
      active = false;
    };
  }, []);

  const announce = () => {
    try {
      localStorage.setItem(AUTH_EVENT, crypto.randomUUID());
    } catch {
      /* Ignore storage restrictions */
    }
  };

  const loadSession = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      const response = await fetch("/api/account/session", {
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      const data = (await response.json().catch(() => null)) as { user?: User | null; csrfToken?: string; message?: string } | null;
      if (!response.ok || !data?.csrfToken) {
        setError(data?.message || "账户服务暂时不可用，请确认后端已启动或稍后重试。");
        setPhase("unavailable");
        return;
      }
      csrf.current = data.csrfToken;
      setUser(data.user || null);
      setPhase("ready");
    } catch {
      setError("无法连接到账户服务，请检查服务状态后重试。");
      setPhase("unavailable");
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void loadSession(), 0);
    return () => clearTimeout(timer);
  }, [loadSession]);

  async function postAccount<T>(path: string, body: object): Promise<T> {
    if (!csrf.current) {
      const sessionRes = await fetch("/api/account/session", { cache: "no-store" });
      const sessionData = (await sessionRes.json().catch(() => null)) as { csrfToken?: string } | null;
      if (sessionData?.csrfToken) csrf.current = sessionData.csrfToken;
    }
    const response = await fetch(`/api/account/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrf.current,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    }).catch(() => {
      throw new Error("网络连接中断，请稍后重试。");
    });
    const data = (await response.json().catch(() => null)) as { message?: string; csrfToken?: string } | null;
    if (data?.csrfToken) csrf.current = data.csrfToken;
    if (!response.ok) {
      throw new Error(data?.message || "操作失败，请稍后重试。");
    }
    return data as T;
  }

  async function handleLoginOrRegister(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (mode === "register" && password !== confirmPassword) {
      setError("两次输入的密码不一致，请检查后重试。");
      return;
    }
    setBusy(true);
    try {
      const payload =
        mode === "register"
          ? { email: email.trim(), displayName: displayName.trim(), researchField: researchField.trim(), password, confirmPassword }
          : { email: email.trim(), password };
      await postAccount<{ user: User; csrfToken: string }>(mode, payload);
      announce();
      router.push(nextPath);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setDevCode("");
    setBusy(true);
    try {
      const result = await postAccount<{ ok: boolean; message: string; devCode?: string }>("password/forgot", {
        email: email.trim(),
      });
      setMessage(result.message);
      if (result.devCode) setDevCode(result.devCode);
      setResetStep("verify");
    } catch (e) {
      setError(e instanceof Error ? e.message : "验证码发送失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password !== confirmPassword) {
      setError("两次输入的新密码不一致。");
      return;
    }
    setBusy(true);
    try {
      const result = await postAccount<{ message: string; csrfToken: string }>("password/reset", {
        email: email.trim(),
        code: code.trim(),
        password,
        confirmPassword,
      });
      announce();
      setMessage(result.message || "密码已重置，请使用新密码登录。");
      setResetStep("done");
      setPassword("");
      setConfirmPassword("");
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "重置失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchAccount() {
    setBusy(true);
    setError("");
    try {
      await postAccount("logout", {});
      setUser(null);
      announce();
    } catch (e) {
      setError(e instanceof Error ? e.message : "退出失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const strength = passwordStrength(password);
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const querySuffix = nextPath !== "/" ? `?next=${encodeURIComponent(nextPath)}` : "";

  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <div className="auth-aside-inner">
          <Link href="/" className="brand auth-brand">
            <span className="paper-mark" aria-hidden="true" />
            <span>DataPaper</span>
          </Link>
          <div className="auth-hero-copy">
            <span className="eyebrow">RESEARCH WORKSPACE</span>
            <h1>连接数据论文与你的研究工作流</h1>
            <p>
              登录 DataPaper 账号，跨设备同步文献收藏、结构化研究笔记与课题筛选进度，让每次数据检索都有迹可循。
            </p>
          </div>
          <ul className="auth-highlights">
            <li>
              <Icon name="folder" />
              <div>
                <strong>云端文献库与笔记</strong>
                <span>自动保存收藏、阅读历史与多设备冲突合并</span>
              </div>
            </li>
            <li>
              <Icon name="book" />
              <div>
                <strong>研究课题持久化</strong>
                <span>按筛选条件记录纳入/排除理由，随时回溯比较</span>
              </div>
            </li>
            <li>
              <Icon name="spark" />
              <div>
                <strong>本地游客记录无损导入</strong>
                <span>登录后可一键导入浏览器中已收藏的文献与笔记</span>
              </div>
            </li>
          </ul>
          <p className="auth-aside-foot">DataPaper · 科研数据论文检索与评估工作台</p>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-top-bar">
          <Link href="/" className="auth-back-link">
            ← 返回工作台
          </Link>
        </div>

        <div className="auth-card">
          <div className="auth-mobile-brand">
            <Link href="/" className="brand">
              <span className="paper-mark" aria-hidden="true" />
              <span>DataPaper</span>
            </Link>
          </div>

          {mode !== "forgot" && (
            <nav className="auth-mode-tabs" aria-label="账号操作切换">
              <Link href={`/login${querySuffix}`} className={mode === "login" ? "active" : ""}>
                登录
              </Link>
              <Link href={`/register${querySuffix}`} className={mode === "register" ? "active" : ""}>
                注册账号
              </Link>
            </nav>
          )}

          <div className="auth-card-header">
            <h2>
              {mode === "login"
                ? "欢迎回来"
                : mode === "register"
                  ? "创建 DataPaper 账号"
                  : "找回密码"}
            </h2>
            <p>
              {mode === "login"
                ? "使用注册邮箱和密码登录，同步你的文献库与课题。"
                : mode === "register"
                  ? "填写基本信息即可开始使用云端文献库与课题管理。"
                  : resetStep === "request"
                    ? "输入注册邮箱，我们将向你发送 6 位一次性重置验证码。"
                    : resetStep === "verify"
                      ? "请输入收到的 6 位验证码，并设置新密码。"
                      : "密码已成功重置，现在可以使用新密码登录。"}
            </p>
          </div>

          {phase === "loading" && (
            <div className="auth-loading" role="status">
              <span className="loader" aria-hidden="true" />
              <span>正在连接账户服务…</span>
            </div>
          )}

          {phase === "unavailable" && (
            <div className="auth-alert auth-alert-error" role="alert">
              <p>{error}</p>
              <div className="auth-alert-actions">
                <button type="button" className="secondary" onClick={() => void loadSession()}>
                  重新连接
                </button>
                <Link href="/" className="secondary">
                  以游客身份继续使用
                </Link>
              </div>
            </div>
          )}

          {phase === "ready" && user && mode !== "forgot" && (
            <div className="auth-signed-in">
              <div className="auth-signed-in-user">
                <span className="avatar-face">{Array.from(user.displayName || "我")[0]}</span>
                <div>
                  <strong>{user.displayName}</strong>
                  <span>{user.email}</span>
                </div>
              </div>
              <p className="account-description">当前浏览器已登录此账号，可以直接进入工作台或退出后切换其他账号。</p>
              <div className="auth-signed-in-actions">
                <Link href={nextPath} className="primary">
                  进入工作台
                </Link>
                <button type="button" className="secondary" disabled={busy} onClick={() => void handleSwitchAccount()}>
                  {busy ? "正在退出…" : "退出并切换账号"}
                </button>
              </div>
            </div>
          )}

          {phase === "ready" && (!user || mode === "forgot") && (
            <>
              {error && (
                <div className="auth-alert auth-alert-error" role="alert">
                  {error}
                </div>
              )}
              {message && (
                <div className="auth-alert auth-alert-success" role="status">
                  {message}
                </div>
              )}

              {(mode === "login" || mode === "register") && (
                <form className="auth-form" onSubmit={handleLoginOrRegister}>
                  <label>
                    <span>邮箱</span>
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={254}
                      placeholder="name@institution.edu"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>

                  {mode === "register" && (
                    <>
                      <label>
                        <span>昵称</span>
                        <input
                          name="displayName"
                          type="text"
                          autoComplete="nickname"
                          required
                          minLength={2}
                          maxLength={100}
                          placeholder="2–100 个字符"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>研究方向（选填）</span>
                        <input
                          name="researchField"
                          type="text"
                          maxLength={500}
                          placeholder="例如：遥感、气候变化、临床随访、单细胞转录组"
                          value={researchField}
                          onChange={(e) => setResearchField(e.target.value)}
                        />
                      </label>
                    </>
                  )}

                  <label>
                    <span className="auth-label-row">
                      <span>密码</span>
                      {mode === "login" && (
                        <Link href={email ? `/forgot-password?email=${encodeURIComponent(email)}` : "/forgot-password"} className="auth-inline-link">
                          忘记密码？
                        </Link>
                      )}
                    </span>
                    <div className="password-field">
                      <input
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete={mode === "login" ? "current-password" : "new-password"}
                        required
                        minLength={8}
                        maxLength={128}
                        placeholder="8–128 位密码"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        aria-label={showPassword ? "隐藏密码" : "显示密码"}
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        <EyeIcon visible={showPassword} />
                      </button>
                    </div>
                    {mode === "register" && password.length > 0 && (
                      <div className="password-strength" aria-live="polite">
                        <div className="strength-bars">
                          {[1, 2, 3].map((step) => (
                            <span key={step} className={strength.score >= step ? `filled level-${strength.score}` : ""} />
                          ))}
                        </div>
                        <small>密码强度：{strength.label}</small>
                      </div>
                    )}
                  </label>

                  {mode === "register" && (
                    <label>
                      <span>确认密码</span>
                      <div className="password-field">
                        <input
                          name="confirmPassword"
                          type={showConfirm ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          maxLength={128}
                          placeholder="再次输入密码"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          className="password-toggle"
                          aria-label={showConfirm ? "隐藏确认密码" : "显示确认密码"}
                          onClick={() => setShowConfirm((v) => !v)}
                        >
                          <EyeIcon visible={showConfirm} />
                        </button>
                      </div>
                      {mismatch && <small className="field-hint-error">两次输入的密码不一致</small>}
                    </label>
                  )}

                  <button type="submit" className="primary auth-submit" disabled={busy || mismatch}>
                    {busy ? "正在处理…" : mode === "register" ? "注册并进入工作台" : "登录"}
                  </button>
                </form>
              )}

              {mode === "forgot" && resetStep === "request" && (
                <form className="auth-form" onSubmit={handleForgotRequest}>
                  <label>
                    <span>注册邮箱</span>
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={254}
                      placeholder="name@institution.edu"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="primary auth-submit" disabled={busy}>
                    {busy ? "正在发送…" : "发送 6 位验证码"}
                  </button>
                </form>
              )}

              {mode === "forgot" && resetStep === "verify" && (
                <form className="auth-form" onSubmit={handleForgotReset}>
                  {devCode && (
                    <div className="auth-dev-code">
                      <span>本地模式验证码：<strong>{devCode}</strong></span>
                      <button type="button" onClick={() => setCode(devCode)}>
                        一键填入
                      </button>
                    </div>
                  )}
                  <label>
                    <span>邮箱</span>
                    <input
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                  <label>
                    <span className="auth-label-row">
                      <span>6 位验证码</span>
                      <button
                        type="button"
                        className="auth-inline-link"
                        disabled={busy}
                        onClick={() => {
                          setResetStep("request");
                          setError("");
                          setMessage("");
                        }}
                      >
                        重新发送
                      </button>
                    </span>
                    <input
                      name="code"
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      placeholder="请输入 6 位数字验证码"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </label>
                  <label>
                    <span>新密码</span>
                    <div className="password-field">
                      <input
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        maxLength={128}
                        placeholder="8–128 位新密码"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        aria-label={showPassword ? "隐藏新密码" : "显示新密码"}
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        <EyeIcon visible={showPassword} />
                      </button>
                    </div>
                    {password.length > 0 && (
                      <div className="password-strength" aria-live="polite">
                        <div className="strength-bars">
                          {[1, 2, 3].map((step) => (
                            <span key={step} className={strength.score >= step ? `filled level-${strength.score}` : ""} />
                          ))}
                        </div>
                        <small>密码强度：{strength.label}</small>
                      </div>
                    )}
                  </label>
                  <label>
                    <span>确认新密码</span>
                    <div className="password-field">
                      <input
                        name="confirmPassword"
                        type={showConfirm ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        maxLength={128}
                        placeholder="再次输入新密码"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        aria-label={showConfirm ? "隐藏确认新密码" : "显示确认新密码"}
                        onClick={() => setShowConfirm((v) => !v)}
                      >
                        <EyeIcon visible={showConfirm} />
                      </button>
                    </div>
                    {mismatch && <small className="field-hint-error">两次输入的密码不一致</small>}
                  </label>
                  <button type="submit" className="primary auth-submit" disabled={busy || mismatch}>
                    {busy ? "正在重置…" : "确认重置密码"}
                  </button>
                </form>
              )}

              {mode === "forgot" && resetStep === "done" && (
                <div className="auth-signed-in-actions">
                  <Link href={email ? `/login?email=${encodeURIComponent(email)}` : "/login"} className="primary auth-submit">
                    前往登录
                  </Link>
                </div>
              )}

              <div className="auth-footer-links">
                {mode === "login" && (
                  <span>
                    还没有账号？<Link href={`/register${querySuffix}`}>立即注册</Link>
                  </span>
                )}
                {mode === "register" && (
                  <span>
                    已有账号？<Link href={`/login${querySuffix}`}>直接登录</Link>
                  </span>
                )}
                {mode === "forgot" && (
                  <span>
                    想起密码了？<Link href="/login">返回登录</Link>
                  </span>
                )}
              </div>
            </>
          )}
        </div>
        <p className="auth-icp-foot">
          <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
            宁ICP备2026005109号
          </a>
        </p>
      </main>
    </div>
  );
}
