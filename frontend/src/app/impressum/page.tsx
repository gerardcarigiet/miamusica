'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';

interface LegalInfo {
  name: string;
  address: string;
  email: string;
  country: string;
  domain: string;
}

export default function ImpressumPage() {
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
        <h1 className="text-2xl font-bold text-neutral-900">Impressum</h1>
        <Link href="/" className="text-xs font-medium text-neutral-500 hover:text-neutral-900 underline">
          Zurück
        </Link>
      </div>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">Verantwortliche Stelle</h2>
        {!loaded ? (
          <p className="text-neutral-400 text-xs">Lade Betreiberangaben...</p>
        ) : (
          <>
            <p className="font-medium text-neutral-900">
              {legal?.name || 'Betreiber dieser MiaMusica-Instanz (siehe Umgebungsvariablen IMPRINT_*)'}
            </p>
            <p>{legal?.address || 'Adresse nicht konfiguriert'}</p>
            <p>{legal?.country || 'Schweiz'}</p>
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
        <h2 className="text-base font-semibold text-neutral-900">Angebot &amp; Geltungsbereich</h2>
        <p>
          MiaMusica ist als freie Open-Source-Software (AGPL-3.0) für Self-Hosting &amp; Desktop verfügbar. Das
          gehostete Cloud-Angebot («MiaMusica Family Cloud») richtet sich aktuell ausschliesslich an Privatkundinnen
          und Privatkunden mit Wohnsitz in der <strong>Schweiz und im Fürstentum Liechtenstein</strong>.
        </p>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">Urheberrecht &amp; Inhalte</h2>
        <p>
          MiaMusica stellt keinerlei urheberrechtlich geschützte Musikinhalte bereit. Die Plattform dient
          ausschliesslich der privaten Verwaltung und Wiedergabe eigener Audiodateien, Audio-CDs und öffentlich
          zugänglicher Webradio-Streams. Nutzerinnen und Nutzer sind selbst für die Einhaltung des jeweils geltenden
          Urheberrechts (insbesondere Art. 19 URG Schweiz zum Eigengebrauch) verantwortlich.
        </p>
        <p>
          Hinweise zu möglichen Rechtsverletzungen richten Sie bitte direkt an{' '}
          {legal?.email ? (
            <a href={`mailto:${legal.email}`} className="text-blue-700 underline">
              {legal.email}
            </a>
          ) : (
            <span>die oben genannte Kontaktadresse</span>
          )}
          .
        </p>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">Haftungsausschluss &amp; Lizenz</h2>
        <p>
          Die Open-Source-Software wird unter der GNU Affero General Public License v3.0 (AGPL-3.0) ohne
          Gewährleistung («AS IS») bereitgestellt. Für das gehostete Cloud-Angebot gelten ergänzend unsere{' '}
          <Link href="/agb" className="text-blue-700 underline">
            AGB
          </Link>
          .
        </p>
      </section>

      <div className="pt-4 border-t border-neutral-200 flex flex-wrap gap-4 text-xs text-neutral-500">
        <Link href="/agb" className="hover:text-neutral-900 underline">
          AGB
        </Link>
        <Link href="/datenschutz" className="hover:text-neutral-900 underline">
          Datenschutzerklärung
        </Link>
        <Link href="/login" className="hover:text-neutral-900 underline">
          Anmeldung
        </Link>
      </div>
    </div>
  );
}
