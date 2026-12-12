import { useState } from "react";

const API = import.meta.env.VITE_API_BASE || "http://localhost:18000/api/v1";

export function App() {
  const [token, setToken] = useState("");
  const [cases, setCases] = useState<unknown[]>([]);
  const [description, setDescription] = useState(
    "The collection dashboard is showing incorrect numbers."
  );

  async function login() {
    const r = await fetch(`${API}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "reporter@resolveai.local", password: "reporter123" }),
    });
    const j = await r.json();
    setToken(j.access_token);
  }

  async function loadCases() {
    const r = await fetch(`${API}/cases`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const j = await r.json();
    setCases(j.items || []);
  }

  async function createCase() {
    await fetch(`${API}/cases`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ description }),
    });
    await loadCases();
  }

  return (
    <main style={{ fontFamily: "system-ui", padding: 24, maxWidth: 900 }}>
      <h1>ResolveAI Console (MVP)</h1>
      <button onClick={login}>Login demo reporter</button>
      <button onClick={loadCases} disabled={!token}>
        List cases
      </button>
      <section>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          style={{ width: "100%", marginTop: 12 }}
        />
        <button onClick={createCase} disabled={!token}>
          Create case
        </button>
      </section>
      <pre>{JSON.stringify(cases, null, 2)}</pre>
    </main>
  );
}