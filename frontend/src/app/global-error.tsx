'use client';

import React from 'react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="de">
      <body
        style={{
          minHeight: '100vh',
          width: '100%',
          margin: 0,
          padding: '24px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0a0512',
          color: '#f1f5f9',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        }}
      >
        <div
          style={{
            maxWidth: '420px',
            width: '100%',
            borderRadius: '24px',
            border: '1px solid rgba(236, 72, 153, 0.35)',
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            padding: '28px 24px',
            textAlign: 'center',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.5)',
          }}
        >
          <h1 style={{ fontSize: '18px', fontWeight: 800, color: '#f472b6', margin: '0 0 12px 0' }}>
            MiaMusica — Unerwarteter Fehler
          </h1>
          <p style={{ fontSize: '13px', color: '#94a3b8', margin: '0 0 20px 0', lineHeight: 1.5 }}>
            Bitte lade die App neu, um fortzufahren.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              padding: '10px 18px',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: '#db2777',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            App neu laden
          </button>
        </div>
      </body>
    </html>
  );
}
