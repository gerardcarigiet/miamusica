export type SupportedLang = 'de' | 'fr' | 'it' | 'rm';

export const SUPPORTED_LANGS: { code: SupportedLang; short: string; label: string }[] = [
  { code: 'de', short: 'DE', label: 'Deutsch' },
  { code: 'fr', short: 'FR', label: 'Français' },
  { code: 'it', short: 'IT', label: 'Italiano' },
  { code: 'rm', short: 'RM', label: 'Rumantsch (Sursilvan)' },
];

export interface AppStrings {
  // Legal links
  imprint: string;
  terms: string;
  privacy: string;
  // Auth / Login
  loginTitle: string;
  loginSubtitle: string;
  usernameLabel: string;
  passwordLabel: string;
  loginBtn: string;
  loginBusy: string;
  forgotPassword: string;
  noAccountYet: string;
  createFamilyLink: string;
  // Signup
  signupTitle: string;
  signupSubtitle: string;
  familyNameLabel: string;
  familyNamePlaceholder: string;
  adminUsernameLabel: string;
  emailOptionalLabel: string;
  countryLabel: string;
  countryCh: string;
  countryLi: string;
  legalConsentPrefix: string;
  legalConsentAnd: string;
  legalConsentSuffix: string;
  legalConsentError: string;
  signupBtn: string;
  signupBusy: string;
  alreadyHaveAccount: string;
  loginLink: string;
  // Billing Modal
  billingHeaderTitle: string;
  billingHeaderSub: string;
  billingMonthly: string;
  billingYearly: string;
  billingTwoMonthsFree: string;
  billingRecommended: string;
  billingFamilySub: string;
  billingFreeTitle: string;
  billingFreeSub: string;
  billingFreeCurrent: string;
  billingFreeIncluded: string;
  billingActivePlan: string;
  billingOpening: string;
  billingCtaMonthly: string;
  billingCtaYearly: string;
  billingPortalHint: string;
  billingPortalBtn: string;
  billingPortalBusy: string;
  billingSelfHostTitle: string;
  billingSelfHostDesc: string;
  billingTrustNote: string;
  // Upgrade Prompt
  upgradeCta: string;
  upgradeLater: string;
  // Core App Navigation (DE/FR/IT/RM)
  navDiscover: string;
  navRadio: string;
  navUpload: string;
  navCdImport: string;
  navLibrarySection: string;
  navTracks: string;
  navPlaylists: string;
  navFavorites: string;
  navAlbums: string;
  navArtists: string;
  navPlan: string;
  navLogout: string;
}

export const APP_STRINGS: Record<SupportedLang, AppStrings> = {
  de: {
    imprint: 'Impressum',
    terms: 'AGB',
    privacy: 'Datenschutz',
    loginTitle: 'Anmelden',
    loginSubtitle: 'Deine private Familien-Mediathek',
    usernameLabel: 'Benutzername',
    passwordLabel: 'Passwort',
    loginBtn: 'Anmelden',
    loginBusy: 'Wird angemeldet...',
    forgotPassword: 'Passwort vergessen?',
    noAccountYet: 'Noch kein Konto?',
    createFamilyLink: '30 Tage kostenlos testen',
    signupTitle: 'Familien-Mediathek starten',
    signupSubtitle: '30 Tage kostenlos ohne Kreditkarte testen · Schweiz & Liechtenstein',
    familyNameLabel: 'Familienname',
    familyNamePlaceholder: 'z. B. Familie Muster',
    adminUsernameLabel: 'Dein Benutzername (Admin)',
    emailOptionalLabel: 'E-Mail (optional, für Passwort-Reset & Rechnungen)',
    countryLabel: 'Wohnsitzland (Cloud-Angebot CH & LI)',
    countryCh: 'Schweiz (CH)',
    countryLi: 'Liechtenstein (LI)',
    legalConsentPrefix:
      'Ich bestätige meinen Wohnsitz in der Schweiz oder Liechtenstein, bin mind. 18 Jahre alt (oder habe die Zustimmung einer erziehungsberechtigten Person) und akzeptiere die',
    legalConsentAnd: 'sowie die',
    legalConsentSuffix: '.',
    legalConsentError: 'Bitte bestätige deinen Wohnsitz (CH/LI) sowie die AGB und Datenschutzerklärung.',
    signupBtn: 'Kostenlos starten',
    signupBusy: 'Wird erstellt...',
    alreadyHaveAccount: 'Bereits ein Konto?',
    loginLink: 'Anmelden',
    billingHeaderTitle: 'Plan, Speicher & Abrechnung',
    billingHeaderSub: 'Transparente Preise · Sichere Abrechnung über Stripe',
    billingMonthly: 'Monatlich',
    billingYearly: 'Jährlich',
    billingTwoMonthsFree: '2 Monate gratis',
    billingRecommended: 'Empfohlen',
    billingFamilySub: 'Schweizer Cloud & alle Pro-Features für die Familie',
    billingFreeTitle: 'Free Cloud',
    billingFreeSub: 'Für immer kostenlos · 1 Nutzer · kein Abo',
    billingFreeCurrent: 'Aktueller Plan',
    billingFreeIncluded: 'Dauerhaft inklusive',
    billingActivePlan: 'Aktueller Plan · Aktiv',
    billingOpening: 'Wird geöffnet...',
    billingCtaMonthly: 'Family Cloud monatlich',
    billingCtaYearly: 'Family Cloud jährlich',
    billingPortalHint: 'Rechnungen, Zahlungsmittel, Planwechsel oder Kündigung jederzeit im Stripe-Kundenportal verwalten.',
    billingPortalBtn: 'Abo & Rechnungen verwalten',
    billingPortalBusy: 'Öffne Portal...',
    billingSelfHostTitle: 'Self-Hosting & Desktop — CHF 0 für immer',
    billingSelfHostDesc:
      'Auf deinem eigenen PC, NAS oder Docker-Server läuft MiaMusica dauerhaft kostenlos mit unbegrenztem eigenem Speicher — komplett unabhängig vom Cloud-Betrieb.',
    billingTrustNote:
      'Kein Lock-in: Deine eigene Musik bleibt immer kostenlos abspielbar — und die MiaMusica-Software (Desktop & Docker Self-Hosting) ist Open Source (AGPL-3.0).',
    upgradeCta: 'Family Cloud freischalten (CHF 6.90/Mt.)',
    upgradeLater: 'Später vielleicht',
    navDiscover: 'Entdecken',
    navRadio: 'Webradio',
    navUpload: 'Musik hochladen',
    navCdImport: 'CD & Import',
    navLibrarySection: 'Meine Sammlung',
    navTracks: 'Mediathek',
    navPlaylists: 'Playlists',
    navFavorites: 'Favoriten',
    navAlbums: 'Alben',
    navArtists: 'Künstler',
    navPlan: 'Abo & Speicher',
    navLogout: 'Abmelden',
  },
  fr: {
    imprint: 'Mentions légales',
    terms: 'CGV (AGB)',
    privacy: 'Confidentialité',
    loginTitle: 'Connexion',
    loginSubtitle: 'Ta médiathèque familiale privée',
    usernameLabel: 'Nom d’utilisateur',
    passwordLabel: 'Mot de passe',
    loginBtn: 'Se connecter',
    loginBusy: 'Connexion...',
    forgotPassword: 'Mot de passe oublié ?',
    noAccountYet: 'Pas encore de compte ?',
    createFamilyLink: 'Essayer 30 jours gratuitement',
    signupTitle: 'Créer ta médiathèque familiale',
    signupSubtitle: '30 jours gratuits sans carte bancaire · Suisse & Liechtenstein',
    familyNameLabel: 'Nom de la famille',
    familyNamePlaceholder: 'p. ex. Famille Rochat',
    adminUsernameLabel: 'Ton nom d’utilisateur (Admin)',
    emailOptionalLabel: 'E-mail (optionnel, pour réinitialisation & factures)',
    countryLabel: 'Pays de résidence (offre Cloud CH & LI)',
    countryCh: 'Suisse (CH)',
    countryLi: 'Liechtenstein (LI)',
    legalConsentPrefix:
      'Je confirme résider en Suisse ou au Liechtenstein, avoir au moins 18 ans (ou l’accord d’un représentant légal) et j’accepte les',
    legalConsentAnd: 'ainsi que la',
    legalConsentSuffix: '.',
    legalConsentError: 'Merci de confirmer ton pays de résidence (CH/LI) ainsi que les CGV et la politique de confidentialité.',
    signupBtn: 'Démarrer gratuitement',
    signupBusy: 'Création...',
    alreadyHaveAccount: 'Déjà un compte ?',
    loginLink: 'Se connecter',
    billingHeaderTitle: 'Plan, stockage & facturation',
    billingHeaderSub: 'Tarifs transparents · Paiement sécurisé via Stripe',
    billingMonthly: 'Mensuel',
    billingYearly: 'Annuel',
    billingTwoMonthsFree: '2 mois offerts',
    billingRecommended: 'Recommandé',
    billingFamilySub: 'Cloud suisse & toutes les fonctions Pro pour la famille',
    billingFreeTitle: 'Free Cloud',
    billingFreeSub: 'Gratuit pour toujours · 1 utilisateur · sans abonnement',
    billingFreeCurrent: 'Plan actuel',
    billingFreeIncluded: 'Inclus pour toujours',
    billingActivePlan: 'Plan actuel · Actif',
    billingOpening: 'Ouverture...',
    billingCtaMonthly: 'Family Cloud mensuel',
    billingCtaYearly: 'Family Cloud annuel',
    billingPortalHint: 'Gère tes factures, moyens de paiement, changements de plan ou résiliation en un clic dans le portail Stripe.',
    billingPortalBtn: 'Gérer abonnement & factures',
    billingPortalBusy: 'Ouverture du portail...',
    billingSelfHostTitle: 'Auto-hébergement & Desktop — CHF 0 pour toujours',
    billingSelfHostDesc:
      'Sur ton propre PC, NAS ou serveur Docker, MiaMusica fonctionne gratuitement pour toujours avec un stockage illimité — indépendamment du cloud.',
    billingTrustNote:
      'Aucun enfermement : ta propre musique reste toujours lisible gratuitement — et MiaMusica (Desktop & Docker) est Open Source (AGPL-3.0).',
    upgradeCta: 'Activer Family Cloud (CHF 6.90/mois)',
    upgradeLater: 'Plus tard',
    navDiscover: 'Découvrir',
    navRadio: 'Webradio',
    navUpload: 'Importer musique',
    navCdImport: 'CD & Import',
    navLibrarySection: 'Ma collection',
    navTracks: 'Médiathèque',
    navPlaylists: 'Playlists',
    navFavorites: 'Favoris',
    navAlbums: 'Albums',
    navArtists: 'Artistes',
    navPlan: 'Plan & stockage',
    navLogout: 'Déconnexion',
  },
  it: {
    imprint: 'Note legali',
    terms: 'CGV (AGB)',
    privacy: 'Privacy',
    loginTitle: 'Accedi',
    loginSubtitle: 'La tua mediateca familiare privata',
    usernameLabel: 'Nome utente',
    passwordLabel: 'Password',
    loginBtn: 'Accedi',
    loginBusy: 'Accesso...',
    forgotPassword: 'Password dimenticata?',
    noAccountYet: 'Non hai ancora un account?',
    createFamilyLink: 'Prova 30 giorni gratis',
    signupTitle: 'Crea la tua mediateca di famiglia',
    signupSubtitle: '30 giorni gratis senza carta di credito · Svizzera & Liechtenstein',
    familyNameLabel: 'Nome della famiglia',
    familyNamePlaceholder: 'es. Famiglia Bernasconi',
    adminUsernameLabel: 'Il tuo nome utente (Admin)',
    emailOptionalLabel: 'E-mail (opzionale, per reset password e fatture)',
    countryLabel: 'Paese di residenza (offerta Cloud CH & LI)',
    countryCh: 'Svizzera (CH)',
    countryLi: 'Liechtenstein (LI)',
    legalConsentPrefix:
      'Confermo la residenza in Svizzera o Liechtenstein, di avere almeno 18 anni (o il consenso di chi esercita la responsabilità genitoriale) e accetto le',
    legalConsentAnd: 'e la',
    legalConsentSuffix: '.',
    legalConsentError: 'Conferma il paese di residenza (CH/LI), le CGV e l’informativa sulla privacy.',
    signupBtn: 'Inizia gratis',
    signupBusy: 'Creazione...',
    alreadyHaveAccount: 'Hai già un account?',
    loginLink: 'Accedi',
    billingHeaderTitle: 'Piano, spazio e fatturazione',
    billingHeaderSub: 'Prezzi trasparenti · Pagamento sicuro tramite Stripe',
    billingMonthly: 'Mensile',
    billingYearly: 'Annuale',
    billingTwoMonthsFree: '2 mesi gratis',
    billingRecommended: 'Consigliato',
    billingFamilySub: 'Cloud svizzero e tutte le funzioni Pro per la famiglia',
    billingFreeTitle: 'Free Cloud',
    billingFreeSub: 'Gratis per sempre · 1 utente · nessun abbonamento',
    billingFreeCurrent: 'Piano attuale',
    billingFreeIncluded: 'Incluso per sempre',
    billingActivePlan: 'Piano attuale · Attivo',
    billingOpening: 'Apertura...',
    billingCtaMonthly: 'Family Cloud mensile',
    billingCtaYearly: 'Family Cloud annuale',
    billingPortalHint: 'Gestisci fatture, metodi di pagamento, cambio piano o disdetta in qualsiasi momento nel portale Stripe.',
    billingPortalBtn: 'Gestisci abbonamento e fatture',
    billingPortalBusy: 'Apertura portale...',
    billingSelfHostTitle: 'Self-Hosting & Desktop — CHF 0 per sempre',
    billingSelfHostDesc:
      'Sul tuo PC, NAS o server Docker, MiaMusica funziona gratis per sempre con spazio illimitato — in modo completamente indipendente dal cloud.',
    billingTrustNote:
      'Nessun vincolo: la tua musica resta sempre riproducibile gratis — e MiaMusica (Desktop & Docker) è Open Source (AGPL-3.0).',
    upgradeCta: 'Attiva Family Cloud (CHF 6.90/mese)',
    upgradeLater: 'Più tardi',
    navDiscover: 'Scopri',
    navRadio: 'Webradio',
    navUpload: 'Carica musica',
    navCdImport: 'CD e Importa',
    navLibrarySection: 'La mia raccolta',
    navTracks: 'Mediateca',
    navPlaylists: 'Playlist',
    navFavorites: 'Preferiti',
    navAlbums: 'Album',
    navArtists: 'Artisti',
    navPlan: 'Piano e spazio',
    navLogout: 'Esci',
  },
  rm: {
    imprint: 'Impressum',
    terms: 'Cundiziuns (AGB)',
    privacy: 'Protecziun da datas',
    loginTitle: 'S’annunziar',
    loginSubtitle: 'Tia medioteca privata da famiglia',
    usernameLabel: 'Num d’utilisader',
    passwordLabel: 'Plaid-clav',
    loginBtn: 'S’annunziar',
    loginBusy: 'S’annunziescha...',
    forgotPassword: 'Emblidau il plaid-clav?',
    noAccountYet: 'Aunc nagin conto?',
    createFamilyLink: 'Empruar gratuit 30 dis',
    signupTitle: 'Aviar la medioteca da famiglia',
    signupSubtitle: '30 dis gratuit senza carta da credit · Svizra & Liechtenstein',
    familyNameLabel: 'Num da famiglia',
    familyNamePlaceholder: 'p. ex. Famiglia Carigiet',
    adminUsernameLabel: 'Tes num d’utilisader (Admin)',
    emailOptionalLabel: 'E-mail (opziunal, per reset & quens)',
    countryLabel: 'Pajais da domicil (purschida Cloud CH & LI)',
    countryCh: 'Svizra (CH)',
    countryLi: 'Liechtenstein (LI)',
    legalConsentPrefix:
      'Jeu confermel mes domicil en Svizra ni el Liechtenstein, hai almein 18 onns (ni il consentiment dils geniturs) ed acceptel las',
    legalConsentAnd: 'sco era la',
    legalConsentSuffix: '.',
    legalConsentError: 'P. pl. confermar il domicil (CH/LI), las cundiziuns (AGB) e la protecziun da datas.',
    signupBtn: 'Entscheiver gratuit',
    signupBusy: 'Vegni creau...',
    alreadyHaveAccount: 'Gia in conto?',
    loginLink: 'S’annunziar',
    billingHeaderTitle: 'Plan, spazi & quens',
    billingHeaderSub: 'Prezis transparents · Pagament segir sur Stripe',
    billingMonthly: 'Per meins',
    billingYearly: 'Per onn',
    billingTwoMonthsFree: '2 meins gratuit',
    billingRecommended: 'Recumandau',
    billingFamilySub: 'Nivla svizra & tuttas funcziuns Pro per la famiglia',
    billingFreeTitle: 'Free Cloud',
    billingFreeSub: 'Gratuit per adina · 1 utilisader · nagin abonnament',
    billingFreeCurrent: 'Plan actual',
    billingFreeIncluded: 'Inclus per adina',
    billingActivePlan: 'Plan actual · Activ',
    billingOpening: 'S’avra...',
    billingCtaMonthly: 'Family Cloud per meins',
    billingCtaYearly: 'Family Cloud per onn',
    billingPortalHint: 'Administrescha quens, mieds da pagament, midada da plan ni disdetga da tut temps el portal da Stripe.',
    billingPortalBtn: 'Administrar abonnament & quens',
    billingPortalBusy: 'Avra il portal...',
    billingSelfHostTitle: 'Atgna installaziun & Desktop — CHF 0 per adina',
    billingSelfHostDesc:
      'Sin tes agen computer, NAS ni server da Docker cuora MiaMusica gratuit per adina cun spazi illimitau — cumplettamein independent dalla nivla.',
    billingTrustNote:
      'Nagin lock-in: tia atgna musica resta adina reproducibla gratuit — e la software MiaMusica (Desktop & Docker) ei Open Source (AGPL-3.0).',
    upgradeCta: 'Activar Family Cloud (CHF 6.90/meins)',
    upgradeLater: 'Pli tard',
    navDiscover: 'Scuvrir',
    navRadio: 'Webradio',
    navUpload: 'Cargar musica',
    navCdImport: 'CD & Import',
    navLibrarySection: 'Mia collecziun',
    navTracks: 'Medioteca',
    navPlaylists: 'Playlists',
    navFavorites: 'Favorits',
    navAlbums: 'Albums',
    navArtists: 'Artists',
    navPlan: 'Plan & spazi',
    navLogout: 'Sortir',
  },
};

export function normalizeLang(raw?: string | null): SupportedLang {
  const code = (raw || '').trim().toLowerCase().slice(0, 2);
  if (code === 'fr' || code === 'it' || code === 'rm' || code === 'de') {
    return code;
  }
  return 'de';
}
