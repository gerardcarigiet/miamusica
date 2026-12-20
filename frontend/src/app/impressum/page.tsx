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
            <p className="font-medium text-neutral-900">{legal?.name || 'MiaMusica Betreiber'}</p>
            {legal?.address && <p>{legal.address}</p>}
            <p>{legal?.country || 'Schweiz'}</p>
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
        <h2 className="text-base font-semibold text-neutral-900">Urheberrecht &amp; Inhalte</h2>
        <p>
          MiaMusica ist eine selbstgehostete Software zur Verwaltung und Wiedergabe eigener Audiodateien,
          Audio-CDs und öffentlich zugänglicher Webradio-Streams. Es werden keinerlei urheberrechtlich
          geschützte Musikinhalte durch die Software bereitgestellt. Betreiber und Nutzer sind selbst für die
          Einhaltung des jeweils geltenden Urheberrechts (z. B. Privatkopie nach Art. 19 URG Schweiz)
          verantwortlich.
        </p>
        {legal?.email && (
          <p>
            Hinweise zu möglichen Rechtsverletzungen richten Sie bitte direkt an{' '}
            <a href={`mailto:${legal.email}`} className="text-blue-700 underline">
              {legal.email}
            </a>
            .
          </p>
        )}
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">Haftungsausschluss &amp; Lizenz</h2>
        <p>
          Die Software wird unter der GNU Affero General Public License v3.0 (AGPL-3.0) mit
          Dual-Licensing-Option ohne Gewährleistung («AS IS») bereitgestellt. Jegliche Haftung für
          Schäden oder Datenverlust aus der Nutzung wird im gesetzlich zulässigen Rahmen ausgeschlossen.
        </p>
      </section>

      <div className="pt-4 border-t border-neutral-200 flex gap-4 text-xs text-neutral-500">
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
