import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Eye, EyeOff } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import axios from "../utils/axios";
import { clearFavoriteHomiesCache } from "../utils/streamFavorites";
import { safeLoginDestination, setAuthToken } from "../utils/auth";
import "./login.css";

const WEB_GOOGLE_FLOW = "xplode:google-web-flow";
const encodeBase64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export default function Login() {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const googleAbort = useRef(null);
  const googleResultHandled = useRef(false);
  const [message, setMessage] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();
  const signingIn = mode === "signin";

  useEffect(() => () => googleAbort.current?.abort(), []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("token")) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
      setMessage({ type: "error", text: "Please start Google sign-in again." });
      return;
    }
    const result = params.get("google");
    if (!result || googleResultHandled.current) return;
    googleResultHandled.current = true;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    let flow;
    try { flow = JSON.parse(sessionStorage.getItem(WEB_GOOGLE_FLOW) || "null"); } catch { flow = null; }
    sessionStorage.removeItem(WEB_GOOGLE_FLOW);
    if (result !== "complete" || !flow?.flowId || !flow?.verifier) {
      setMessage({ type: "error", text: "Google sign-in was not completed. Please try again." });
      return;
    }
    setBusy(true);
    axios.post("/auth/google/desktop/poll", flow).then(({ data }) => {
      if (data.status !== "complete" || !data.token) throw new Error("Google sign-in could not be completed.");
      clearFavoriteHomiesCache();
      setAuthToken(data.token);
      const destination = safeLoginDestination(location.state?.from || sessionStorage.getItem("xplode:login-return"));
      sessionStorage.removeItem("xplode:login-return");
      navigate(destination, { replace: true });
    }).catch((error) => setMessage({ type: "error", text: error.response?.data?.message || error.message || "Could not finish Google sign-in. Please try again." })).finally(() => setBusy(false));
  }, [navigate, location.state]);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setStep(1);
    setOtp("");
    setMessage(null);
    setShowPassword(false);
  };

  const sendCode = async () => {
    const response = await axios.post("/users/send-otp", { email });
    if (!response.data.success) throw new Error(response.data.message || "Could not send the code. Please try again.");
    setStep(2);
    setMessage({ type: "success", text: response.data.message || "Verification code sent." });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (signingIn) {
        const response = await axios.post("/users/login", { email, password });
        if (!response.data.success) throw new Error(response.data.message || "Could not sign in. Please try again.");
        clearFavoriteHomiesCache();
        setAuthToken(response.data.token);
        navigate(safeLoginDestination(location.state?.from), { replace: true });
      } else if (step === 1) {
        await sendCode();
      } else {
        const response = await axios.post("/users/verify-otp", { email, otp, name, password });
        if (!response.data.success) throw new Error(response.data.message || "Invalid code. Please try again.");
        clearFavoriteHomiesCache();
        setAuthToken(response.data.token);
        navigate(safeLoginDestination(location.state?.from), { replace: true });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.response?.data?.message || error.message || "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const resendCode = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await sendCode();
    } catch (error) {
      setMessage({ type: "error", text: error.response?.data?.message || error.message || "Could not send the code. Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    if (window.__XPLODE_DESKTOP__?.googleSignIn) {
      const controller = new AbortController();
      googleAbort.current = controller;
      setBusy(true);
      setGooglePending(true);
      setMessage({ type: "success", text: "Complete Google sign-in in your browser, then return to Xplode." });
      try {
        const token = await window.__XPLODE_DESKTOP__.googleSignIn({ signal: controller.signal });
        if (controller.signal.aborted) return;
        clearFavoriteHomiesCache();
        setAuthToken(token);
        navigate(safeLoginDestination(location.state?.from), { replace: true });
      } catch (error) {
        if (!controller.signal.aborted) setMessage({ type: "error", text: error.response?.data?.message || error.message || "Could not sign in with Google. Please try again." });
      } finally {
        if (googleAbort.current === controller) { googleAbort.current = null; setBusy(false); setGooglePending(false); }
      }
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const verifier = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = encodeBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      const { data } = await axios.post("/auth/google/desktop/start", { challenge, client: "web" });
      if (!/^desktop_v1_[A-Za-z0-9_-]{43}$/.test(data?.flowId || "")) throw new Error("Could not start Google sign-in.");
      sessionStorage.setItem(WEB_GOOGLE_FLOW, JSON.stringify({ flowId: data.flowId, verifier }));
      sessionStorage.setItem("xplode:login-return", safeLoginDestination(location.state?.from));
      const server = import.meta.env.VITE_SERVER_ORIGIN || "http://localhost:5000";
      const url = new URL("/api/auth/google/desktop/authorize", server);
      url.searchParams.set("state", data.flowId);
      window.location.assign(url.href);
    } catch (error) {
      setBusy(false);
      setMessage({ type: "error", text: error.response?.data?.message || error.message || "Could not start Google sign-in. Please try again." });
    }
  };

  return (
    <main className={`auth-page ${signingIn ? "" : "auth-page--signup"}`}>
      <div className="auth-art" aria-hidden="true">
        <img className="auth-art-signin" src="/LoginPage/character.png" alt="" />
        <img className="auth-art-signup" src="/LoginPage/character2.png" alt="" />
      </div>
      <section className="auth-panel" aria-labelledby="auth-heading">
        <div className="auth-content" key={mode}>
          <div className="auth-masthead">
            <Link to="/store" aria-label="Xplode store"><img className="auth-logo" src="/New%20Assets/LOGO.svg" alt="Xplode" /></Link>
            <Link className="auth-store-link" to="/store"><ArrowLeft size={15} aria-hidden="true" /> Back to store</Link>
          </div>
          <div className="auth-card">
          <div className="auth-card-label"><span>YOUR XPLODE ACCOUNT</span><span>{signingIn ? "SIGN IN" : `STEP 0${step} / 02`}</span></div>
          <div className="auth-intro">
            <h1 id="auth-heading">{signingIn ? "Welcome back." : step === 2 ? "Check your email." : "Create account."}</h1>
            <p>{signingIn ? "Sign in to continue to Xplode." : step === 2 ? `Enter the verification code sent to ${email}.` : "Your games and your people, all in one place."}</p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {!signingIn && step === 1 && (
              <label className="auth-field">Name
                <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Enter your name" autoComplete="name" required />
              </label>
            )}
            {(signingIn || step === 1) && (
              <>
                <label className="auth-field">Email
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Enter your email" autoComplete="email" required />
                </label>
                <label className="auth-field">Password
                  <span className="auth-password">
                    <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" autoComplete={signingIn ? "current-password" : "new-password"} required />
                    <button type="button" className="auth-password-toggle" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>
                      {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                    </button>
                  </span>
                </label>
              </>
            )}
            {!signingIn && step === 2 && (
              <label className="auth-field">Verification code
                <input value={otp} onChange={(event) => setOtp(event.target.value)} placeholder="Enter your code" inputMode="numeric" autoComplete="one-time-code" required />
              </label>
            )}
            {message && <p className={`auth-message auth-message--${message.type}`} role={message.type === "error" ? "alert" : "status"}>{message.text}</p>}
            <button className="auth-primary" type="submit" disabled={busy}>
              {busy ? "Please wait..." : signingIn ? "Sign in" : step === 2 ? "Verify and create account" : "Send verification code"}
            </button>
          </form>

          {!signingIn && step === 2 ? (
            <div className="auth-code-actions">
              <button type="button" disabled={busy} onClick={resendCode}>Resend code</button>
              <button type="button" disabled={busy} onClick={() => { setStep(1); setOtp(""); setMessage(null); }}>Change email</button>
            </div>
          ) : (
            <>
              <div className="auth-divider"><span>or</span></div>
              <button className="auth-google" type="button" onClick={handleGoogle} disabled={busy}>
                <img src="/LoginPage/google.png" alt="" /> Continue with Google
              </button>
              {googlePending && <button type="button" className="auth-store-link" onClick={() => { googleAbort.current?.abort(); setMessage(null); }}>Cancel Google sign-in</button>}
            </>
          )}
          <p className="auth-switch">
            {signingIn ? "New to Xplode?" : "Already have an account?"}{" "}
            <button type="button" disabled={busy} onClick={() => switchMode(signingIn ? "signup" : "signin")}>
              {signingIn ? "Create account" : "Sign in"} <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </p>
          </div>
          <div className="auth-bottom-line" aria-hidden="true"><span>GAMES / PEOPLE / COMMUNITY</span><span>XPLODE</span></div>
        </div>
      </section>
    </main>
  );
}
