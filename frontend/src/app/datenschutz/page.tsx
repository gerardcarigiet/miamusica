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
        (<strong>revDSG</strong>) über die Bearbeitung von Personendaten beim Betrieb dieser MiaMusica-Instanz.
      </p>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">1. Verantwortliche Stelle</h2>
        {!loaded ? (
          <p className="text-neutral-400 text-xs">Lade Betreiberangaben...</p>
        ) : (
          <>
            <p className="font-medium text-neutral-900">
              {legal?.name || 'Betreiber dieser MiaMusica-Instanz (siehe Umgebungsvariablen IMPRINT_*)'}
            </p>
            <p>
              {legal?.address || 'Adresse nicht konfiguriert'} · {legal?.country || 'Schweiz'}
            </p>
            <p>
              E-Mail:{' '}
              {legal?.email ? (
                <a href={`mailto:${legal.email}`} className="text-blue-700 underline">
                  {legal.email}
                </a>
              ) : (
                <span>nicht konfiguriert</span>
              )}
            </p>
          </>
        )}
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">2. Grundsatz: Privacy-First &amp; kein Tracking</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Kein Google Analytics</strong>, keine Werbe-Netzwerke, keine Social-Media-Tracker.</li>
          <li><strong>Keine Werbe-Cookies:</strong> Es wird ausschliesslich ein technisch notwendiges Session-Cookie für die Anmeldung verwendet.</li>
          <li><strong>Lokale Audio-Analyse:</strong> BPM, Tonart, Stimmung, Lautheit und Wellenformen werden lokal auf diesem Server berechnet — es werden keine Audiodateien an KI-Clouds gesendet.</li>
        </ul>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">3. Welche Daten gespeichert werden</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Kontodaten:</strong> Familienname, Benutzername, sicher gehashtes Passwort (bcrypt), optionale E-Mail-Adresse (Passwort-Reset / Abrechnung) und Rolle (Admin/Familie). Bei Cloud-Registrierung werden Wohnsitzland (CH/LI) und AGB-Zustimmung datensparsam geprüft.</li>
          <li><strong>Nutzungsdaten:</strong> Playlists, Favoriten, Dislikes, Musik-Tagebuch, Hörverlauf sowie hochgeladene Audiodateien (strikt pro Familie isoliert).</li>
          <li><strong>Technische Server-Logs:</strong> IP-Adresse, Zeitstempel und aufgerufene Pfade zur Sicherstellung von Betrieb und Missbrauchsschutz.</li>
        </ul>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">4. Dienstleister &amp; optionale externe Schnittstellen</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Server &amp; Cloud-Speicher (im SaaS-Betrieb):</strong> Betrieb auf verwaltetem VPS sowie Object Storage über Infomaniak Network SA (Schweiz, Region <code>ch-dk-2</code>).</li>
          <li><strong>Zahlungsabwicklung (Stripe — Irland / USA):</strong> Bei kostenpflichtigem Upgrade werden E-Mail, Rechnungsadresse und interne Benutzer-/Familien-ID an Stripe Payments Europe, Ltd. (Irland) bzw. Stripe, Inc. (USA) übermittelt (Garantien nach Art. 16 f. revDSG: Swiss-U.S. Data Privacy Framework / EU-Standardvertragsklauseln).</li>
          <li><strong>E-Mail-Versand (SMTP):</strong> Versand von Passwort-Reset-Links über den konfigurierten Mailserver.</li>
          <li><strong>Optionale Metadaten- &amp; Komfortdienste (nur bei aktiver Nutzung):</strong> MusicBrainz (CD-Erkennung), Cover Art Archive (Internet Archive, USA — CD-Cover), AcoustID (Audio-Fingerprinting), Deezer/iTunes Search (Cover), Wikipedia (Künstlerfotos), <code>radio-browser.info</code> (Webradio), LRCLIB (Songtexte, sofern aktiviert), YouTube (<code>youtube-nocookie.com</code> bei eingebetteten Videos) sowie optional <code>ntfy.sh</code> für Betreiber-Systemwarnungen.</li>
        </ul>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">5. Speicherdauer, Löschung &amp; Ihre Rechte</h2>
        <p>
          Sie haben gemäss Schweizer revDSG jederzeit das Recht auf Auskunft, Berichtigung, Herausgabe (Datenexport)
          sowie Löschung Ihrer gespeicherten Daten. Familien-Administratoren können ihre gesamte Familien-Mediathek
          inkl. aller Audiodateien jederzeit selbstständig löschen (laufende Stripe-Abos werden dabei automatisch
          beendet) oder per E-Mail an die oben genannte Kontaktadresse löschen lassen. Aus technischen Gründen können
          gelöschte Daten noch bis zu 14 Tage in verschlüsselten Sicherheitskopien (Backups) verbleiben, bevor sie
          automatisch überschrieben werden. Zuständige Aufsichtsbehörde ist der Eidgenössische Datenschutz- und
          Öffentlichkeitsbeauftragte (EDÖB, Bern).
        </p>
      </section>

      <div className="pt-4 border-t border-neutral-200 flex flex-wrap gap-4 text-xs text-neutral-500">
        <Link href="/impressum" className="hover:text-neutral-900 underline">
          Impressum
        </Link>
        <Link href="/agb" className="hover:text-neutral-900 underline">
          AGB
        </Link>
        <Link href="/login" className="hover:text-neutral-900 underline">
          Anmeldung
        </Link>
      </div>
    </div>
  );
}
