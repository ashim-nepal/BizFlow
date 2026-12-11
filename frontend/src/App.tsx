import { useEffect, useState } from 'react'
import { env } from './config/env'
import './App.css'

function App() {
  const [status, setStatus] = useState("Checking backend...");

  useEffect(() => {
    fetch(`${env.apiUrl}/health`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Backend request failed");
        }

        return response.json();
      })
      .then((data) => {
        setStatus(data.status);
      })
      .catch(() => {
        setStatus("Backend connection failed");
      });
  }, []);

  return (
     <main style={{ padding: "40px", fontFamily: "Arial" }}>
      <h1>{env.appName}</h1>
      <p>Business management, simplified.</p>

      <h2>Backend Connection</h2>
      <p>{status}</p>
      {env.demoMode && <p>Demo mode is enabled.</p>}
    </main>
  )
}

export default App
