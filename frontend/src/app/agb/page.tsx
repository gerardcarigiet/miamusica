'use client';

import React from 'react';
import Link from 'next/link';

export default function AgbPage() {
  return (
    <div className="w-full max-w-2xl mx-auto bg-white text-neutral-900 border border-neutral-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm font-sans">
      <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">Allgemeine Geschäftsbedingungen (AGB)</h1>
          <p className="text-xs text-neutral-500 mt-1">
            Stand: Dezember 2026 · Gehostetes Cloud-Angebot von miamusica.io
          </p>
        </div>
        <Link href="/" className="text-xs font-medium text-neutral-500 hover:text-neutral-900 underline">
          Zurück
        </Link>
      </div>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">1. Anbieter &amp; Geltungsbereich (CH &amp; LI)</h2>
        <p>
          Anbieter des gehosteten Cloud-Angebots («MiaMusica Free Cloud» und «MiaMusica Family Cloud») ist{' '}
          <strong>miamusica.io (Einzelunternehmen), Inhaber: Gérard Carigiet, Via Tgariel 22, 7165 Broil, Schweiz</strong>.
        </p>
        <p>
          Das gehostete Cloud-Angebot richtet sich aktuell ausschliesslich an Privatkundinnen und Privatkunden mit
          Wohnsitz in der <strong>Schweiz (CH)</strong> oder im <strong>Fürstentum Liechtenstein (LI)</strong>. Mit der
          Registrierung bestätigen Sie Ihren Wohnsitz in CH oder LI sowie Ihre Handlungsfähigkeit (mindestens 18 Jahre
          oder Zustimmung einer erziehungsberechtigten Person).
        </p>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">2. Testphase, Preise &amp; Kündigung</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>30 Tage kostenlos testen (ohne Kreditkarte):</strong> Neue Konten starten ohne Zahlungsmethode in der Testphase und wechseln danach automatisch auf den kostenlosen Free-Plan (3 GB), falls kein Abo gewählt wird.</li>
          <li><strong>Kostenpflichtige Pläne:</strong> Abos (Family Cloud) oder Einmalkäufe (Pro Studio) werden erst bei aktivem Upgrade über Stripe abgerechnet. Alle Preise in CHF (aktuell nicht MwSt.-pflichtig nach Art. 10 MWSTG).</li>
          <li><strong>Kündigung:</strong> Abos sind jederzeit im Stripe-Kundenportal zum Ende der laufenden Periode kündbar.</li>
        </ul>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">3. Urheberrecht &amp; zulässige Nutzung</h2>
        <p>
          Sie dürfen ausschliesslich eigene oder rechtmässig erworbene Audiodateien für den privaten Eigengebrauch im
          engen Familien- und Freundeskreis (Art. 19 URG Schweiz) speichern. Jede öffentliche Verbreitung oder
          Weitergabe an unbeteiligte Dritte ist untersagt. Bei begründeten Hinweisen auf Rechtsverletzungen kann der
          Anbieter Inhalte oder Konten sperren.
        </p>
      </section>

      <section className="space-y-1.5 text-sm leading-relaxed text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-900">4. Haftung, Löschung &amp; anwendbares Recht</h2>
        <p>
          Bitte bewahren Sie stets lokale Backups Ihrer Originaldateien auf. Die Haftung für leichte Fahrlässigkeit
          sowie Datenverlust wird im gesetzlich zulässigen Rahmen ausgeschlossen. Es gilt ausschliesslich{' '}
          <strong>Schweizer Recht</strong> (unter Ausschluss des CISG).
        </p>
      </section>

      <div className="pt-4 border-t border-neutral-200 flex flex-wrap gap-4 text-xs text-neutral-500">
        <Link href="/impressum" className="hover:text-neutral-900 underline">
          Impressum
        </Link>
        <Link href="/datenschutz" className="hover:text-neutral-900 underline">
          Datenschutzerklärung
        </Link>
        <Link href="/signup" className="hover:text-neutral-900 underline">
          Registrieren
        </Link>
      </div>
    </div>
  );
}
