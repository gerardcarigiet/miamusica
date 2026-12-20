'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';

interface LegalInfo {
  name: string;
  address: string;
  email: string;
  country: string;
}

export default function DatenschutzPage() {
  const [legal, setLegal] = useState<LegalInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    axios
      .get('/api/extras/legal')
      .then((res) => setLegal(res.data))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  return (
    <div className="w-full max-w-2xl mx-auto bg-white text-neutral-900 border border-neutral-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm font-sans">
      <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
        <h1 className="text-2xl font-bold text-neutral-900">Datenschutzerklärung</h1>
        <Link href="/" className="text-xs font-medium text-neutral-500 hover:text-neutral-900 underline">
          Zurück
        </Link>
      </div>

      <p className="text-sm text-neutral-700 leading-relaxed">
        Diese Datenschutzerklärung informiert gemäss dem Schweizer Bundesgesetz über den Datenschutz
        (<strong>revDSG</strong>) sowie der Europäischen Datenschutz-Grundverordnung (<strong>DSGVO</strong>)
        über die Bearbeitung von Personendaten beim Betrieb dieser MiaMusica-Instanz.
      </p>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">1. Verantwortliche Stelle</h2>
        {!loaded ? (
          <p className="text-neutral-400 text-xs">Lade Betreiberangaben...</p>
        ) : (
          <>
            <p className="font-medium text-neutral-900">{legal?.name || 'MiaMusica Betreiber'}</p>
            <p>
              {legal?.address ? `${legal.address} · ` : ''}{legal?.country || 'Schweiz'}
            </p>
            {legal?.email && (
              <p>
                E-Mail:{' '}
                <a href={`mailto:${legal.email}`} className="text-blue-700 underline">
                  {legal.email}
                </a>
              </p>
            )}
          </>
        )}
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">2. Grundsatz: Privacy-First &amp; kein Tracking</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Kein Google Analytics</strong>, keine Werbe-Netzwerke, keine Social-Media-Tracker.</li>
          <li><strong>Keine Werbe-Cookies:</strong> Es wird ausschliesslich ein technisch notwendiges Session-Cookie für die Anmeldung verwendet.</li>
          <li><strong>100 % lokale Audio-Analyse:</strong> BPM, Tonart, Stimmung, Lautheit und Wellenformen werden vollständig lokal auf diesem Server berechnet — es werden keine Audiodateien an KI-Clouds gesendet.</li>
        </ul>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">3. Welche Daten gespeichert werden</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Kontodaten:</strong> Benutzername, sicher gehashtes Passwort (bcrypt) und Rolle (Admin/Familie).</li>
          <li><strong>Nutzungsdaten (lokal):</strong> Playlists, Favoriten, Dislikes, Hörverlauf (für Wrapped &amp; Familien-Trends) sowie optional hochgeladene Audiodateien.</li>
          <li><strong>Technische Server-Logs:</strong> IP-Adresse, Zeitstempel und aufgerufene Pfade zur Sicherstellung von Betrieb und Missbrauchsschutz.</li>
        </ul>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">4. Optionale externe Schnittstellen</h2>
        <p>
          Nur bei aktiver Nutzung der jeweiligen Funktion werden reine Metadaten-Anfragen (Künstler-/Albumname,
          niemals Benutzerkonten) an öffentliche Dienste gestellt: MusicBrainz (CD-Erkennung), Deezer/iTunes
          Search (Cover &amp; Erscheinungsjahr), Wikipedia (Künstlerfotos) sowie <code>radio-browser.info</code>{' '}
          (Webradio-Verzeichnis). Anonyme Globale Trends sind standardmässig <strong>deaktiviert (Opt-In)</strong>.
        </p>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">5. Ihre Rechte</h2>
        <p>
          Sie haben jederzeit das Recht auf Auskunft, Berichtigung sowie Löschung Ihrer gespeicherten Daten.
          Wenden Sie sich dazu einfach an die oben genannte Kontaktadresse.
        </p>
      </section>

      <div className="pt-4 border-t border-neutral-200 flex gap-4 text-xs text-neutral-500">
        <Link href="/impressum" className="hover:text-neutral-900 underline">
          Impressum
        </Link>
        <Link href="/login" className="hover:text-neutral-900 underline">
          Anmeldung
        </Link>
      </div>
    </div>
  );
}
