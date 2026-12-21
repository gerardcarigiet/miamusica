/* MiaMusica Website i18n — 4 Swiss National Languages: DE, FR, IT, RM (Sursilvan) */
(function () {
  const SUPPORTED = ['de', 'fr', 'it', 'rm'];
  const STORAGE_KEY = 'miamusica_lang';

  const T = {
    fr: {
      pageTitle: 'MiaMusica — Ta propre musique. Pour toujours.',
      skipLink: 'Aller au contenu principal',
      navHighlights: 'Points forts',
      navValue: 'Avantages',
      navPricing: 'Tarifs',
      navStart: 'Démarrer',
      navFaq: 'FAQ',
      navDownload: '⬇️ Télécharger l’app',
      heroBadge: '30 jours d’essai gratuit · Projet Open Source indépendant de Suisse',
      heroTitle: 'Ta propre musique — pour toujours.',
      heroSub:
        'Redonne vie à ta collection de CD, vinyles et MP3 — dans un studio Hi-Fi privé pour toute la famille. Avec journal musical, jukebox années 50, analyse audio locale et CarPlay : dans le Family Cloud suisse ou auto-hébergé gratuitement pour toujours.',
      heroCtaCloud: '🚀 Essayer 30 jours gratuitement',
      heroCtaDesktop: '⬇️ Télécharger l’app Desktop',
      heroCtaPricing: 'Tarifs & formules',
      heroMetaTrial: '🎁 30 jours gratuits sans carte bancaire',
      highlightsKicker: 'Pourquoi MiaMusica',
      highlightsTitle: 'Charme rétro et médiathèque privée moderne',
      highlightsSub:
        'Fini les abonnements de streaming coûteux et les serveurs multimédias austères. MiaMusica transforme ta propre collection en véritable expérience.',
      f1Title: 'CD audio, CD MP3 & Vinyle',
      f1Desc:
        'Insère, identifie, importe : CD audio avec pochettes MusicBrainz et mode lot, CD MP3/données sans réencodage, dossier surveillé et enregistrement analogique.',
      f2Title: 'Jukebox rétro 50s & Thèmes',
      f2Desc:
        'Jukebox plein écran avec changeur de mini-vinyles mécanique, double VU-mètre, forme d’onde 80 barres, karaoké live et mode quotidien ou studio.',
      f3Title: 'Intelligence musicale locale',
      f3Desc:
        'Analyse automatique BPM, tonalité Camelot, ambiance et volume (LUFS), radar d’humeur 2D, ADN musical et <em>Sweet Fades</em> harmoniques — 100 % sans IA cloud.',
      f4Title: 'Un vrai esprit de famille',
      f4Desc:
        'Journal musical avec souvenirs par morceau, suggestions familiales en 1 clic, <em>Listen Together</em>, <em>MiaMusica Connect</em>, file de fête et invitations QR.',
      f5Title: 'Hub Desktop natif',
      f5Desc:
        'Application native pour macOS, Windows & Linux avec synchronisation automatique de dossier en HTTPS, contrôle depuis la barre de menus, touches média et export USB.',
      f6Title: 'Web-App mobile (PWA) & CarPlay',
      f6Desc:
        'Installable sur l’écran d’accueil (PWA) avec cache hors ligne, mode économie 128 kbps et Drive Mode, plus API Subsonic complète (<code>/rest/*</code>) pour Apple CarPlay & Android Auto.',
      valueKicker: 'Ce qui rend MiaMusica unique',
      valueTitle: 'Plus qu’un lecteur — une maison pour votre musique',
      valueSub:
        'Contrôle total sur ta collection, allié à un design Hi-Fi chaleureux, une analyse locale intelligente et de vraies fonctions familiales.',
      thValue: 'Avantage',
      thStreaming: 'Streaming classique',
      thMediaServer: 'Serveurs simples',
      row1: 'Ta musique reste 100 % ta propriété — aucune perte en cas de résiliation',
      row2: '0 publicité, 0 suivi, écran de connexion discret',
      row3: 'Jukebox rétro années 50, changeur mini-LP et 25+ univers visuels',
      row4: 'Analyse locale BPM/tonalité/ambiance & Sweet Fades sans IA cloud',
      row5: 'Journal musical familial, Listen Together & suggestions en 1 clic',
      row6: 'Import direct de CD audio, CD MP3 & vinyles dans l’app Desktop',
      row7: 'Apple CarPlay, Android Auto & mode hors ligne en déplacement',
      pricingKicker: 'Tarifs & formules',
      pricingTitle: 'Deux voies claires — honnêtes et sans abonnement imposé',
      pricingSub:
        'Utilise MiaMusica gratuitement pour toujours sur ton propre PC ou serveur — ou choisis notre Family Cloud suisse clé en main (30 jours gratuits).',
      p1Badge: 'Open Source · AGPL-3.0',
      p1Title: 'Auto-hébergement & Desktop',
      p1Period: '/ pour toujours',
      p1Desc:
        'Sur ton propre PC, NAS ou serveur — totalement indépendant, sans compte et sans frais récurrents.',
      p1L1: '<strong>Stockage propre illimité</strong> sur ton PC, NAS ou serveur Docker',
      p1L2: '<strong>100 % indépendant :</strong> fonctionne pour toujours — même si <code>miamusica.io</code> s’arrête un jour',
      p1L3: '<strong>Aucun enfermement :</strong> tes fichiers restent locaux, ouverts et toujours lisibles',
      p1L4: '<strong>Puissance complète :</strong> import CD audio, CD MP3 & vinyle, analyse locale, jukebox 50s & CarPlay/Subsonic',
      p1L5: 'Soutien volontaire possible à tout moment via notre <a href="#unterstuetzen" style="color:var(--cyan);text-decoration:underline;">Pièce de jukebox dorée (fonds studio 70/30)</a>',
      p1Btn: 'Voir Local & Docker',
      p2Badge: 'Recommandé · 30 jours gratuits',
      p2Title: 'Family Cloud',
      p2Period: '/ mois',
      p2Alt: 'ou CHF 69.– / an (2 mois offerts)',
      p2Desc:
        'La médiathèque familiale suisse clé en main, sans serveur personnel ni maintenance technique.',
      p2Trial: '30 jours gratuits sans carte bancaire · puis compte gratuit 3 Go automatique · mise à niveau facultative.',
      p2L1: '<strong>100 Go de stockage suisse</strong> avec sauvegardes automatiques (Infomaniak CH)',
      p2L2: '<strong>Jusqu’à 6 membres de la famille</strong> avec invitation QR & journal musical',
      p2L3: '<strong>Toutes les fonctions Pro & 25+ univers</strong> (platines rétro Hi-Fi, vinyle, bande magnétique & jukebox 50s)',
      p2L4: '<strong>DJ Allegra</strong>, <em>Listen Together</em>, radar d’humeur 2D & ADN musical local',
      p2L5: '<strong>Apple CarPlay & Android Auto</strong> via l’API Subsonic',
      p2L6: 'Résiliable chaque mois en un clic dans le portail Stripe',
      p2Btn: '🚀 Essayer 30 jours gratuitement',
      c1Title: '~CHF 1.15 par membre de la famille',
      c1Desc: 'CHF 6.90 / mois pour jusqu’à 6 personnes, 100 Go de cloud suisse, sauvegardes auto et 0 % de pub.',
      c2Title: '100 % ta propriété — aucun enfermement',
      c2Desc: 'Tes fichiers audio t’appartiennent toujours et restent lisibles localement ou en auto-hébergement.',
      c3Title: '0 pub · 0 tracking · 0 IA cloud',
      c3Desc: 'Confidentialité suisse pure sans vente de données, sans algorithmes opaques ni frais cachés.',
      pricingFootnote:
        'Paiement sécurisé via Stripe · Sans risque : après 30 jours gratuits sans carte bancaire, ton compte passe automatiquement au plan gratuit (3 Go) si tu ne choisis pas d’abonnement. L’offre cloud hébergée s’adresse exclusivement aux particuliers en <strong>Suisse & au Liechtenstein</strong> (l’auto-hébergement et l’app Desktop sont gratuits dans le monde entier).',
      startKicker: 'Prêt en 3 minutes',
      startTitle: 'Tu choisis comment tourne MiaMusica',
      startSub: 'Logiciel gratuit & Open Source pour toujours — avec hébergement suisse clé en main en option.',
      w1Tag: '1 · Desktop · Gratuit',
      w1Title: '🏠 Démarrer en local',
      w1Desc: 'Installe l’app Desktop, choisis un dossier ou insère un CD et écoute tout de suite — sans compte, sans cloud, 100 % local.',
      w1Btn: 'Télécharger (macOS / Win / Linux)',
      w2Tag: '2 · Auto-hébergement · Gratuit (AGPL-3.0)',
      w2Title: '🔧 Propre serveur / NAS',
      w2Desc: 'Démarre en 3 commandes Docker sur ton VPS, serveur maison ou NAS et partage avec toute la famille & CarPlay.',
      w2Btn: 'GitHub & guide Docker',
      w3Tag: '3 · Family Cloud · 30 jours gratuits',
      w3Title: '☁️ Family Cloud (Suisse & LI)',
      w3Desc: 'Démarre ta médiathèque familiale isolée sur infrastructure suisse en 30 secondes — 30 jours de fonctions Pro gratuites sans carte bancaire (3 Go), puis 3 Go gratuits ou Family Cloud en option avec 100 Go & sauvegardes (CHF 6.90/mois, 30 premiers jours gratuits via Stripe).',
      w3Btn: '🚀 Essayer 30 jours gratuitement',
      quickstartLabel: 'Démarrage rapide Auto-hébergement (Option 2) :',
      copyBtn: '📋 Copier les commandes',
      faqKicker: 'Questions fréquentes',
      faqTitle: 'L’essentiel en un coup d’œil',
      faqSub: 'Des réponses claires sur l’auto-hébergement, l’import CD/vinyle, CarPlay, la confidentialité et notre Family Cloud suisse.',
      faqQ1: 'À qui s’adresse MiaMusica ?',
      faqA1:
        'MiaMusica est pensé pour les familles et collectionneurs qui veulent vivre leurs propres CD, vinyles et fichiers audio durablement, en privé et ensemble — avec journal musical, playlists partagées, <em>Listen Together</em>, invitations QR, jukebox 50s et Apple CarPlay, sans pub ni abonnement imposé.',
      faqQ2: 'Qu’est-ce qui distingue MiaMusica du streaming classique et des serveurs simples ?',
      faqA2:
        'Chez MiaMusica, ta musique t’appartient à 100 % — rien ne disparaît en cas de résiliation. En plus du self-hosting Docker et de la compatibilité Subsonic (CarPlay/Android Auto), tu profites d’une app Desktop dédiée pour ripper CD audio, CD MP3 et vinyles, d’une analyse locale BPM/tonalité/humeur sans IA cloud et de 25+ univers Hi-Fi.',
      faqQ3: 'Puis-je importer directement mes anciens CD audio, CD MP3 et vinyles ?',
      faqA3:
        'Oui. L’app Desktop MiaMusica (macOS, Windows, Linux) reconnaît les CD audio avec métadonnées et pochettes MusicBrainz, importe les CD MP3/données sans réencodage (tags ID3 conservés) et inclut un enregistreur analogique pour vinyles et cassettes ainsi qu’un dossier surveillé.',
      faqQ4: 'MiaMusica fonctionne-t-il avec Apple CarPlay et Android Auto ?',
      faqA4:
        'Oui. MiaMusica fournit une API Subsonic REST complète (<code>/rest/*</code>) compatible avec Amperfy, Substreamer ou Symfonium, plus un Drive Mode intégré et le cache hors ligne dans la PWA mobile.',
      faqQ5: 'Comment fonctionne l’essai de 30 jours et que se passe-t-il ensuite ?',
      faqA5:
        'Les nouveaux comptes démarrent automatiquement avec 30 jours d’essai gratuit de toutes les fonctions Pro — sans carte bancaire. Après 30 jours, le compte passe automatiquement au plan gratuit (3 Go) sans aucuns frais. L’abonnement Stripe (100 Go, jusqu’à 6 membres) ne démarre que si tu actives Family Cloud.',
      faqQ6: 'MiaMusica est-il gratuit et Open Source ?',
      faqA6:
        'Oui. MiaMusica est publié sous licence GNU AGPL-3.0. Sur ton propre PC, NAS ou serveur Docker, il fonctionne gratuitement pour toujours avec un stockage illimité et en totale indépendance. Le Family Cloud suisse (CHF 6.90/mois ou CHF 69.–/an, 30 jours gratuits) et la Pièce de jukebox dorée sont entièrement optionnels.',
      faqCtaStrong: 'Ta question n’est pas là ?',
      faqCtaRest: ' Demande à DJ Allegra — 100 % local dans ton navigateur, sans IA cloud.',
      faqCtaBtn: 'Ouvrir DJ Allegra',
      supportKicker: 'Origine & soutien',
      supportTitle: 'Des Grisons — pour une musique vivante',
      supportP1:
        'MiaMusica est développé de manière indépendante dans les Grisons et reste libre et utilisable en local. Les contributions volontaires vont (après frais de paiement) à <strong>70&nbsp;% pour l’exploitation et le développement</strong> et à <strong>30&nbsp;% dans notre fonds temps de studio</strong> pour la jeune musique romanche.',
      supportPill1: '🪙 Pièce de jukebox dorée dès CHF&nbsp;2.–',
      supportPill2: '70&nbsp;% Exploitation &amp; développement',
      supportPill3: '30&nbsp;% Fonds temps de studio',
      supportPill4: 'Objectif : CHF&nbsp;1’000 = 1&nbsp;jour de studio',
      supportP2:
        'Dès que CHF&nbsp;1’000 sont réunis, nous finançons une journée de studio avec ingénieur du son dans les Grisons — versée directement au studio partenaire, attribuée avec un organisme culturel romanche indépendant. 100&nbsp;% des droits restent aux musiciennes et musiciens.',
      supportMeta: 'Remarque : pas d’association reconnue d’utilité publique — les contributions ne sont pas déductibles fiscalement.',
      supportMail: 'Écrire en cas d’intérêt →',
      footerSub: 'Projet Open Source indépendant de Suisse · Sans garantie, utilisation sous propre responsabilité.',
      footerImprint: 'Mentions légales',
      footerTerms: 'CGV (AGB)',
      footerPrivacy: 'Confidentialité',
      footerA11y: 'Accessibilité',
    },

    it: {
      pageTitle: 'MiaMusica — La tua musica. Per sempre.',
      skipLink: 'Vai al contenuto principale',
      navHighlights: 'Punti di forza',
      navValue: 'Vantaggi',
      navPricing: 'Prezzi',
      navStart: 'Inizia',
      navFaq: 'FAQ',
      navDownload: '⬇️ Scarica l’app',
      heroBadge: '30 giorni gratis · Progetto Open Source indipendente dalla Svizzera',
      heroTitle: 'La tua musica — per sempre.',
      heroSub:
        'Ridai vita alla tua collezione di CD, vinili e MP3 — in uno studio Hi-Fi privato per tutta la famiglia. Con diario musicale, jukebox anni ’50, analisi audio locale e CarPlay: nella Family Cloud svizzera o self-hosted gratis per sempre.',
      heroCtaCloud: '🚀 Prova 30 giorni gratis',
      heroCtaDesktop: '⬇️ Scarica l’app Desktop',
      heroCtaPricing: 'Prezzi e piani',
      heroMetaTrial: '🎁 30 giorni gratis senza carta di credito',
      highlightsKicker: 'Perché MiaMusica',
      highlightsTitle: 'Fascino retrò e mediateca privata moderna',
      highlightsSub:
        'Basta abbonamenti di streaming costosi e media server freddi. MiaMusica trasforma la tua collezione in un’esperienza viva.',
      f1Title: 'CD audio, CD MP3 e Vinile',
      f1Desc:
        'Inserisci, riconosci, importa: CD audio con copertine MusicBrainz e modalità batch, CD MP3/dati senza ricodifica, watch-folder e registrazione analogica.',
      f2Title: 'Jukebox retrò anni ’50 e Temi',
      f2Desc:
        'Jukebox a schermo intero con cambiadischi mini-LP meccanico, doppio VU-meter, forma d’onda a 80 barre, karaoke live e modalità quotidiana o studio.',
      f3Title: 'Intelligenza musicale locale',
      f3Desc:
        'Analisi automatica di BPM, tonalità Camelot, umore e volume (LUFS), radar dell’umore 2D, DNA musicale e <em>Sweet Fades</em> armonici — 100 % senza IA cloud.',
      f4Title: 'Vero spirito di famiglia',
      f4Desc:
        'Diario musicale con ricordi per brano, consigli di famiglia in 1 clic, <em>Listen Together</em>, <em>MiaMusica Connect</em>, coda party e inviti QR.',
      f5Title: 'Hub Desktop nativo',
      f5Desc:
        'App nativa per macOS, Windows e Linux con sincronizzazione automatica HTTPS della cartella musicale, controlli nella barra dei menu, tasti multimediali ed export USB.',
      f6Title: 'Web-App mobile (PWA) e CarPlay',
      f6Desc:
        'Direttamente sulla schermata Home (PWA) con cache offline, risparmio dati 128 kbps e Drive Mode, più API Subsonic completa (<code>/rest/*</code>) per Apple CarPlay e Android Auto.',
      valueKicker: 'Cosa rende MiaMusica speciale',
      valueTitle: 'Più di un player — una casa per la vostra musica',
      valueSub:
        'Pieno controllo sulla tua collezione, unito a un caldo design Hi-Fi, analisi locale intelligente e autentiche funzioni familiari.',
      thValue: 'Valore aggiunto',
      thStreaming: 'Streaming classico',
      thMediaServer: 'Server semplici',
      row1: 'La musica resta al 100 % tua — nessuna perdita in caso di disdetta',
      row2: '0 pubblicità, 0 tracciamento, schermata di accesso discreta',
      row3: 'Jukebox retrò anni ’50, cambiadischi mini-LP e 25+ mondi visivi',
      row4: 'Analisi locale BPM/tonalità/umore e Sweet Fades senza IA cloud',
      row5: 'Diario musicale di famiglia, Listen Together e consigli in 1 clic',
      row6: 'Importazione diretta di CD audio, CD MP3 e vinili nell’app Desktop',
      row7: 'Apple CarPlay, Android Auto e modalità offline in viaggio',
      pricingKicker: 'Prezzi e piani',
      pricingTitle: 'Due strade chiare — oneste e senza obbligo di abbonamento',
      pricingSub:
        'Usa MiaMusica gratis per sempre sul tuo PC o server — oppure scegli la nostra Family Cloud svizzera pronta all’uso (30 giorni gratis).',
      p1Badge: 'Open Source · AGPL-3.0',
      p1Title: 'Self-Hosting & Desktop',
      p1Period: '/ per sempre',
      p1Desc:
        'Sul tuo PC, NAS o server — completamente indipendente, senza account e senza costi ricorrenti.',
      p1L1: '<strong>Spazio proprio illimitato</strong> sul tuo PC, NAS o server Docker',
      p1L2: '<strong>100 % indipendente:</strong> funziona per sempre — anche se un giorno <code>miamusica.io</code> si ferma',
      p1L3: '<strong>Nessun vincolo:</strong> i tuoi file restano locali, aperti e sempre riproducibili',
      p1L4: '<strong>Potenza completa:</strong> import CD audio, CD MP3 e vinile, analisi locale, jukebox 50s e CarPlay/Subsonic',
      p1L5: 'Sostegno volontario possibile in ogni momento con la nostra <a href="#unterstuetzen" style="color:var(--cyan);text-decoration:underline;">Moneta Jukebox d’oro (fondo studio 70/30)</a>',
      p1Btn: 'Scopri Locale & Docker',
      p2Badge: 'Consigliato · 30 giorni gratis',
      p2Title: 'Family Cloud',
      p2Period: '/ mese',
      p2Alt: 'oppure CHF 69.– / anno (2 mesi gratis)',
      p2Desc:
        'La mediateca familiare svizzera chiavi in mano, senza server proprio né manutenzione tecnica.',
      p2Trial: '30 giorni gratis senza carta di credito · poi account gratuito da 3 GB automatico · upgrade sempre facoltativo.',
      p2L1: '<strong>100 GB di spazio svizzero</strong> con backup automatici (Infomaniak CH)',
      p2L2: '<strong>Fino a 6 membri della famiglia</strong> con invito QR e diario musicale',
      p2L3: '<strong>Tutte le funzioni Pro e 25+ mondi</strong> (deck Hi-Fi retrò, vinile, nastro e jukebox anni ’50)',
      p2L4: '<strong>DJ Allegra</strong>, <em>Listen Together</em>, radar dell’umore 2D e DNA musicale locale',
      p2L5: '<strong>Apple CarPlay e Android Auto</strong> tramite API Subsonic',
      p2L6: 'Disdicibile ogni mese con un clic nel portale Stripe',
      p2Btn: '🚀 Prova 30 giorni gratis',
      c1Title: '~CHF 1.15 per membro della famiglia',
      c1Desc: 'CHF 6.90 / mese per fino a 6 persone con 100 GB di cloud svizzero, backup automatici e 0 % pubblicità.',
      c2Title: '100 % tua proprietà — nessun lock-in',
      c2Desc: 'I tuoi file audio restano sempre tuoi e riproducibili in locale o in self-hosting.',
      c3Title: '0 pubblicità · 0 tracking · 0 IA cloud',
      c3Desc: 'Pura privacy svizzera senza vendita di dati, senza algoritmi estranei e senza costi nascosti.',
      pricingFootnote:
        'Pagamento sicuro tramite Stripe · Nessun rischio: dopo i 30 giorni gratuiti senza carta di credito, il tuo account passa automaticamente al piano gratuito (3 GB) se non scegli un abbonamento. L’offerta cloud ospitata è riservata ai privati in <strong>Svizzera e Liechtenstein</strong> (self-hosting e app Desktop sono gratuiti in tutto il mondo).',
      startKicker: 'Pronto in 3 minuti',
      startTitle: 'Decidi tu come funziona MiaMusica',
      startSub: 'Software gratuito e Open Source per sempre — con hosting svizzero chiavi in mano opzionale.',
      w1Tag: '1 · Desktop · Gratis',
      w1Title: '🏠 Inizia in locale',
      w1Desc: 'Installa l’app Desktop, scegli una cartella o inserisci un CD e ascolta subito — senza account, senza cloud, tutto in locale.',
      w1Btn: 'Scarica (macOS / Win / Linux)',
      w2Tag: '2 · Self-Hosting · Gratis (AGPL-3.0)',
      w2Title: '🔧 Proprio server / NAS',
      w2Desc: 'Avvia in 3 comandi Docker sul tuo VPS, server domestico o NAS e condividi con tutta la famiglia e CarPlay.',
      w2Btn: 'GitHub e guida Docker',
      w3Tag: '3 · Family Cloud · 30 giorni gratis',
      w3Title: '☁️ Family Cloud (Svizzera & LI)',
      w3Desc: 'Avvia la tua mediateca familiare isolata su infrastruttura svizzera in 30 secondi — 30 giorni di funzioni Pro gratis senza carta di credito (3 GB), poi 3 GB gratis o Family Cloud opzionale con 100 GB e backup (CHF 6.90/mese, primi 30 giorni gratis via Stripe).',
      w3Btn: '🚀 Prova 30 giorni gratis',
      quickstartLabel: 'Avvio rapido Self-Hosting (Opzione 2):',
      copyBtn: '📋 Copia comandi',
      faqKicker: 'Domande frequenti',
      faqTitle: 'Tutto l’essenziale a colpo d’occhio',
      faqSub: 'Risposte chiare su self-hosting, importazione CD/vinile, CarPlay, privacy e la nostra Family Cloud svizzera.',
      faqQ1: 'Per chi è pensato MiaMusica?',
      faqA1:
        'MiaMusica è creato per famiglie e collezionisti che vogliono vivere i propri CD, vinili e file audio in modo duraturo, privato e condiviso — con diario musicale, playlist di famiglia, <em>Listen Together</em>, inviti QR, jukebox anni ’50 e Apple CarPlay, senza pubblicità né vincoli.',
      faqQ2: 'Cosa distingue MiaMusica dallo streaming classico e dai server semplici?',
      faqA2:
        'Con MiaMusica la musica resta al 100 % tua — nulla sparisce se disdici. Unisce self-hosting Docker e piena compatibilità Subsonic (CarPlay/Android Auto) a un’app Desktop per rippare CD audio, CD MP3 e vinili, analisi locale BPM/tonalità/umore senza IA cloud e 25+ mondi Hi-Fi.',
      faqQ3: 'Posso importare direttamente i miei vecchi CD audio, CD MP3 e vinili?',
      faqA3:
        'Sì. L’app Desktop MiaMusica (macOS, Windows, Linux) riconosce i CD audio con metadati e copertine MusicBrainz, importa CD MP3/dati senza ricodifica (tag ID3 preservati) e offre un registratore analogico per vinili e cassette oltre al watch-folder automatico.',
      faqQ4: 'MiaMusica funziona con Apple CarPlay e Android Auto?',
      faqA4:
        'Sì. MiaMusica espone un’API Subsonic REST completa (<code>/rest/*</code>) compatibile con Amperfy, Substreamer o Symfonium, più una modalità guida (Drive Mode) e memoria offline nella PWA mobile.',
      faqQ5: 'Come funziona la prova di 30 giorni e cosa succede dopo?',
      faqA5:
        'I nuovi account partono con 30 giorni di prova gratuita di tutte le funzioni Pro — senza carta di credito. Dopo 30 giorni l’account passa automaticamente al piano gratuito (3 GB) senza costi. L’abbonamento Stripe (100 GB, fino a 6 membri) parte solo se scegli attivamente Family Cloud.',
      faqQ6: 'MiaMusica è gratuito e Open Source?',
      faqA6:
        'Sì. MiaMusica è distribuito con licenza GNU AGPL-3.0. Sul tuo PC, NAS o server Docker funziona gratis per sempre con spazio illimitato e piena indipendenza. La Family Cloud svizzera (CHF 6.90/mese o CHF 69.–/anno, 30 giorni gratis) e la Moneta Jukebox d’oro sono del tutto facoltative.',
      faqCtaStrong: 'La tua domanda non c’era?',
      faqCtaRest: ' Chiedi a DJ Allegra — 100 % locale nel browser, senza IA cloud.',
      faqCtaBtn: 'Apri DJ Allegra',
      supportKicker: 'Origini e sostegno',
      supportTitle: 'Dai Grigioni — per una musica viva',
      supportP1:
        'MiaMusica nasce in modo indipendente nei Grigioni e resta libero e utilizzabile in locale. I contributi volontari vanno (al netto delle commissioni) per il <strong>70&nbsp;% a esercizio e sviluppo</strong> e per il <strong>30&nbsp;% al nostro fondo studio</strong> per la giovane musica romancia.',
      supportPill1: '🪙 Moneta Jukebox d’oro da CHF&nbsp;2.–',
      supportPill2: '70&nbsp;% Esercizio e sviluppo',
      supportPill3: '30&nbsp;% Fondo tempo in studio',
      supportPill4: 'Obiettivo: CHF&nbsp;1’000 = 1&nbsp;giorno in studio',
      supportP2:
        'Appena raggiunti CHF&nbsp;1’000, finanziamo una giornata in studio con tecnico del suono nei Grigioni — pagata direttamente allo studio partner e assegnata con un ente culturale romancio indipendente. Il 100&nbsp;% dei diritti resta ai musicisti.',
      supportMeta: 'Nota: non siamo un’associazione di pubblica utilità — i contributi non sono deducibili fiscalmente.',
      supportMail: 'Scrivici se interessato →',
      footerSub: 'Progetto Open Source indipendente dalla Svizzera · Senza garanzia, utilizzo sotto propria responsabilità.',
      footerImprint: 'Note legali',
      footerTerms: 'CGV (AGB)',
      footerPrivacy: 'Privacy',
      footerA11y: 'Accessibilità',
    },

    rm: {
      pageTitle: 'MiaMusica — Tia atgna musica. Per adina.',
      skipLink: 'Siglir al cuntegn principal',
      navHighlights: 'Puncts ferms',
      navValue: 'Avantatgs',
      navPricing: 'Prezis',
      navStart: 'Entscheiver',
      navFaq: 'Damondas',
      navDownload: '⬇️ Telecargar l’app',
      heroBadge: 'Empruar gratuit 30 dis · Project Open Source independent ord la Svizra',
      heroTitle: 'Tia atgna musica — per adina.',
      heroSub:
        'Fa reviver tia collecziun da CDs, plattas e MP3s — sco studio da Hi-Fi privat per l’entira famiglia. Cun diari da musica, jukebox dils onns 50, analisa d’audio locala e CarPlay: ella Family Cloud svizra ni gratuit per adina sin tes agen computer ni server.',
      heroCtaCloud: '🚀 Empruar gratuit 30 dis',
      heroCtaDesktop: '⬇️ Telecargar l’app Desktop',
      heroCtaPricing: 'Prezis & plans',
      heroMetaTrial: '🎁 30 dis gratuit senza carta da credit',
      highlightsKicker: 'Pertgei MiaMusica',
      highlightsTitle: 'Charm retro entaupa medioteca privata moderna',
      highlightsSub:
        'Fin cun abonnaments da streaming cars e servers sitgs. MiaMusica fa ord tia atgna collecziun in veritabel eveniment.',
      f1Title: 'CD d’audio, CD da MP3 & Platta',
      f1Desc:
        'Mett’en, enconuscha, importescha: CDs d’audio cun cuvertas da MusicBrainz e modus da massa, CDs da MP3 senza recodar, ordinatur survegliau ed registraziun analogica.',
      f2Title: 'Jukebox retro dils onns 50 & Designs',
      f2Desc:
        'Jukebox sin tut il visur cun midader mecanic da mini-plattas, dus VU-meters, unda d’audio da 80 stangas, karaoke live e modus da mintgadi ni da studio.',
      f3Title: 'Intelligenza da musica locala',
      f3Desc:
        'Analisa automatica da BPM, tonalitad Camelot, atmosfera e volum (LUFS), radar d’atmosfera 2D, DNA musical e <em>Sweet Fades</em> armonics — 100 % senza IA ella nivla.',
      f4Title: 'Veritabel sentiment da famiglia',
      f4Desc:
        'Diari da musica cun regurdientschas per canzun, recumandaziuns da famiglia cun 1 clic, <em>Listen Together</em>, <em>MiaMusica Connect</em>, glista da festa ed invitaziuns QR.',
      f5Title: 'Centrala da Desktop nativa',
      f5Desc:
        'App nativa per macOS, Windows & Linux cun sincronisaziun automatica HTTPS, controlla ella barra da menu, tastas da media ed export sin USB.',
      f6Title: 'Web-App mobila (PWA) & CarPlay',
      f6Desc:
        'Direct sco Web-App (PWA) sin tes telefonin cun memoria offline, modus da spargnar datas da 128 kbps e Drive Mode, pli API Subsonic cumpletta (<code>/rest/*</code>) per Apple CarPlay & Android Auto.',
      valueKicker: 'Tgei che fa MiaMusica spezial',
      valueTitle: 'Dapli ch’in player — ina casa per vossa musica',
      valueSub:
        'Controlla cumpletta sur tia atgna collecziun, cumbinada cun design da Hi-Fi cauld, analisa locala e veritablas funcziuns da famiglia.',
      thValue: 'Avantatg',
      thStreaming: 'Streaming classic',
      thMediaServer: 'Servers simpels',
      row1: 'Tia musica resta 100 % tia proprietad — nagina sperdita tier ina disdetga',
      row2: '0 reclama, 0 tracking, pagina d’annunzia discreta',
      row3: 'Jukebox retro dils onns 50, midader da mini-plattas & 25+ munds visuals',
      row4: 'Analisa locala da BPM/tonalitad/atmosfera & Sweet Fades senza IA ella nivla',
      row5: 'Diari da musica da famiglia, Listen Together & tips cun 1 clic',
      row6: 'Import direct da CDs d’audio, CDs da MP3 & plattas ell’app Desktop',
      row7: 'Apple CarPlay, Android Auto & memoria offline per da viadi',
      pricingKicker: 'Prezis & plans',
      pricingTitle: 'Duas vias claras — honestas e senza sforz d’abonnament',
      pricingSub:
        'Utilisescha MiaMusica gratuit per adina sin tes agen computer ni server — ni tscherna nossa Family Cloud svizra pronta (empruar gratuit 30 dis).',
      p1Badge: 'Open Source · AGPL-3.0',
      p1Title: 'Atgna installaziun & Desktop',
      p1Period: '/ per adina',
      p1Desc:
        'Sin tes agen computer, NAS ni server — cumplettamein independent, senza conto e senza cuosts currents.',
      p1L1: '<strong>Agen spazi illimitau</strong> sin tes computer, NAS ni server da Docker',
      p1L2: '<strong>100 % independent:</strong> funcziunescha per adina — era sche <code>miamusica.io</code> cala in gi',
      p1L3: '<strong>Nagin lock-in:</strong> tias datotecas restan localas, aviartas ed adina legiblas',
      p1L4: '<strong>Tutta forza:</strong> import da CDs d’audio, CDs da MP3 & plattas, analisa locala, jukebox 50s & CarPlay/Subsonic',
      p1L5: 'Sustegn voluntari da tut temps pusseivel cun nossa <a href="#unterstuetzen" style="color:var(--cyan);text-decoration:underline;">Muneida da jukebox dad aur (fonds da studio 70/30)</a>',
      p1Btn: 'Veser Local & Docker',
      p2Badge: 'Recumandau · 30 dis gratuit',
      p2Title: 'Family Cloud',
      p2Period: '/ meins',
      p2Alt: 'ni CHF 69.– / onn (2 meins gratuit)',
      p2Desc:
        'La medioteca da famiglia svizra pronta senza agen server e senza lavur tecnica.',
      p2Trial: 'Empruar gratuit 30 dis senza carta da credit · suenter conto gratuit da 3 GB · upgrade adina opziunal.',
      p2L1: '<strong>100 GB spazi svizzer</strong> incl. copias da segirezza automaticas (Infomaniak CH)',
      p2L2: '<strong>Entochen 6 commembers da famiglia</strong> cun invitaziun QR & diari da musica',
      p2L3: '<strong>Tuttas funcziuns Pro & 25+ munds</strong> (Hi-Fi retro, platta, bindel & jukebox dils onns 50)',
      p2L4: '<strong>DJ Allegra</strong>, <em>Listen Together</em>, radar d’atmosfera 2D & DNA musical local',
      p2L5: '<strong>Apple CarPlay & Android Auto</strong> sur l’API Subsonic',
      p2L6: 'Disdir da tut temps mintga meins cun in clic el portal da Stripe',
      p2Btn: '🚀 Empruar gratuit 30 dis',
      c1Title: '~CHF 1.15 per commember da famiglia',
      c1Desc: 'CHF 6.90 / meins per entochen 6 persunas incl. 100 GB nivla svizra, backups automatics e 0 % reclama.',
      c2Title: '100 % tia proprietad — nagin lock-in',
      c2Desc: 'Tias datotecas d’audio audan adina a ti e restan adina reproduciblas localmein ni sin agen server.',
      c3Title: '0 reclama · 0 tracking · 0 IA ella nivla',
      c3Desc: 'Sfera privata svizra pura senza vendita da datas, senza algoritms jasters e senza cuosts zuppai.',
      pricingFootnote:
        'Pagament segir sur Stripe · Nagin risc: suenter ils 30 dis gratuits senza carta da credit mida tes conto automaticamein sil plan gratuit (3 GB), sche ti na tschernas nagin abonnament. La purschida da nivla ei exclusiva per privats en <strong>Svizra & el Liechtenstein</strong> (l’atgna installaziun e l’app Desktop ein gratuitas sin tut il mund).',
      startKicker: 'Pront en 3 minutas',
      startTitle: 'Ti decidas co MiaMusica cuora',
      startSub: 'Software gratuita & Open Source per adina — opziunal cun hosting svizzer pront.',
      w1Tag: '1 · Desktop · Gratuit',
      w1Title: '🏠 Entscheiver localmein',
      w1Desc: 'Installescha l’app Desktop, tscherna in ordinatur ni mett’en ina CD ed auda immediat — senza conto, senza nivla, tut local.',
      w1Btn: 'Telecargar (macOS / Win / Linux)',
      w2Tag: '2 · Atgna installaziun · Gratuit (AGPL-3.0)',
      w2Title: '🔧 Agen server / NAS',
      w2Desc: 'Lantscha en 3 cumonds cun Docker sin tes VPS, server da casa ni NAS e parta cun l’entira famiglia & CarPlay.',
      w2Btn: 'GitHub & instrucziun Docker',
      w3Tag: '3 · Family Cloud · 30 dis gratuit',
      w3Title: '☁️ Family Cloud (Svizra & LI)',
      w3Desc: 'Aviar en 30 secundas tia atgna medioteca da famiglia isolada sin infrastructura svizra — 30 dis tuttas funcziuns Pro gratuit senza carta da credit (3 GB), suenter 3 GB gratuit ni Family Cloud opziunala cun 100 GB & backups (CHF 6.90/meins, emprems 30 dis gratuit sur Stripe).',
      w3Btn: '🚀 Empruar gratuit 30 dis',
      quickstartLabel: 'Aviar spert per agen server (Opziun 2):',
      copyBtn: '📋 Copiar ils cumonds',
      faqKicker: 'Damondas frequentas',
      faqTitle: 'Tut igl essenzial sin in’egliada',
      faqSub: 'Rispostas claras davart atgna installaziun, import da CD/plattas, CarPlay, protecziun da datas e nossa Family Cloud svizra.',
      faqQ1: 'Per tgi ei MiaMusica fatgs?',
      faqA1:
        'MiaMusica ei fatgs per famiglias e collecziunaders da musica che vulan guder lur atgnas CDs, plattas e datotecas d’audio a moda durabla, privata e communabla — cun diari da musica, playlists communablas, <em>Listen Together</em>, invitaziuns QR, jukebox dils onns 50 ed Apple CarPlay, senza reclama.',
      faqQ2: 'Tgei differenziescha MiaMusica da streaming classic e servers simpels?',
      faqA2:
        'Tier MiaMusica auda tia musica per 100 % a ti — nuot svanescha tier ina disdetga. MiaMusica cumbinescha atgna installaziun cun Docker e cumpatibladad Subsonic (CarPlay/Android Auto) cun in’app Desktop per importar CDs d’audio, CDs da MP3 e plattas, analisa locala da BPM/tonalitad/atmosfera senza IA ella nivla e 25+ munds da Hi-Fi.',
      faqQ3: 'Pos jeu importar directamein mias veglias CDs d’audio, CDs da MP3 e plattas?',
      faqA3:
        'Gie. L’app Desktop da MiaMusica (macOS, Windows, Linux) enconuscha CDs d’audio automaticamein incl. metadatas e cuvertas da MusicBrainz, importescha CDs da MP3 senza recodar (tags ID3 restan) ed ha in registrader analog per plattas e cassettas sco era in ordinatur survegliau.',
      faqQ4: 'Funcziunescha MiaMusica cun Apple CarPlay ed Android Auto?',
      faqA4:
        'Gie. MiaMusica porscha in’API Subsonic REST cumpletta (<code>/rest/*</code>) che funcziunescha cun apps sco Amperfy, Substreamer ni Symfonium. Plinavon ha la Web-App mobila in agen Drive Mode e memoria offline.',
      faqQ5: 'Co funcziunescha il test da 30 dis e tgei schabegia suenter?',
      faqA5:
        'Contos novs entscheivan automaticamein cun in test da 30 dis da tuttas funcziuns Pro — cumplettamein senza carta da credit. Suenter 30 dis mida tes conto automaticamein sil plan gratuit (3 GB) senza cuosts. Pir cura che ti tschernas activamein Family Cloud (100 GB, entochen 6 commembers) entscheiva l’abonnament sur Stripe.',
      faqQ6: 'Ei MiaMusica gratuits ed Open Source?',
      faqA6:
        'Gie. MiaMusica ei in project Open Source independent ord la Svizra sut licenza GNU AGPL-3.0. Sin tes agen computer, NAS ni server da Docker cuora MiaMusica gratuit per adina e cumplettamein independent — cun spazi illimitau. La Family Cloud svizra (CHF 6.90/meins ni CHF 69.–/onn, 30 dis gratuit) e la Muneida da jukebox dad aur ein cumplettamein opziunalas.',
      faqCtaStrong: 'Tia damonda era buca cò?',
      faqCtaRest: ' Damonda DJ Allegra — 100 % local en tes navigatur, senza IA ella nivla.',
      faqCtaBtn: 'Avrir DJ Allegra',
      supportKicker: 'Derivonza & sustegn',
      supportTitle: 'Ord il Grischun — per musica viva',
      supportP1:
        'MiaMusica nascha independentamein el Grischun e resta liber ed utilisabel localmein. Contribuziuns voluntarias van (suenter eventualas taxas da pagament) per <strong>70&nbsp;% en menaschi & svilup</strong> e per <strong>30&nbsp;% en nies fonds da temps da studio</strong> per giuvna musica romontscha.',
      supportPill1: '🪙 Muneida da jukebox dad aur naven da CHF&nbsp;2.–',
      supportPill2: '70&nbsp;% Menaschi &amp; svilup',
      supportPill3: '30&nbsp;% Fonds da temps da studio',
      supportPill4: 'Finamira: CHF&nbsp;1’000 = 1&nbsp;gi da studio',
      supportP2:
        'Cura che CHF&nbsp;1’000 ein contonschi, finanziein nus in gi da studio incl. tecnica da tun el Grischun — pagau directamein al studio partenari ed attribuiu cun in’instituziun culturala romontscha independenta. 100&nbsp;% dils dretgs restan tier las musicistas ed ils musicists.',
      supportMeta: 'Remartga: nagina uniun d’utilitad publica — contribuziuns ein buca deduciblas dalla taglia.',
      supportMail: 'Scriver en cass d’interess →',
      footerSub: 'Project Open Source independent ord la Svizra · Senza garanzia, utilisaziun sin atgna responsabladad.',
      footerImprint: 'Impressum',
      footerTerms: 'Cundiziuns (AGB)',
      footerPrivacy: 'Protecziun da datas',
      footerA11y: 'Accessibladad',
    },
  };

  // Capture original German text/HTML before any switch
  const originals = new Map();

  function captureOriginals() {
    if (originals.size > 0) return;
    originals.set('__title__', document.title);
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      originals.set(el, { mode: 'text', val: el.textContent });
    });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      originals.set(el, { mode: 'html', val: el.innerHTML });
    });
  }

  function detectLang() {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = (params.get('lang') || '').toLowerCase().slice(0, 2);
      if (SUPPORTED.includes(q)) return q;
    } catch (_) {}
    try {
      const saved = (localStorage.getItem(STORAGE_KEY) || '').toLowerCase().slice(0, 2);
      if (SUPPORTED.includes(saved)) return saved;
    } catch (_) {}
    const nav = (navigator.language || 'de').toLowerCase().slice(0, 2);
    if (SUPPORTED.includes(nav)) return nav;
    return 'de';
  }

  function applyLang(lang) {
    if (!SUPPORTED.includes(lang)) lang = 'de';
    captureOriginals();
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch (_) {}

    const dict = T[lang];
    if (!dict) {
      document.title = originals.get('__title__') || document.title;
      originals.forEach((orig, el) => {
        if (el === '__title__') return;
        if (orig.mode === 'html') el.innerHTML = orig.val;
        else el.textContent = orig.val;
      });
    } else {
      if (dict.pageTitle) document.title = dict.pageTitle;
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (key && dict[key] !== undefined) el.textContent = dict[key];
      });
      document.querySelectorAll('[data-i18n-html]').forEach((el) => {
        const key = el.getAttribute('data-i18n-html');
        if (key && dict[key] !== undefined) el.innerHTML = dict[key];
      });
    }

    // Propagate language seamlessly to app.miamusica.io links
    document.querySelectorAll('a[href^="https://app.miamusica.io/"]').forEach((a) => {
      try {
        const u = new URL(a.getAttribute('href'));
        if (lang === 'de') u.searchParams.delete('lang');
        else u.searchParams.set('lang', lang);
        a.setAttribute('href', u.toString());
      } catch (_) {}
    });

    // Update switcher button active state
    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      const active = btn.getAttribute('data-lang-btn') === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyLang(btn.getAttribute('data-lang-btn'));
      });
    });
    const initial = detectLang();
    if (initial !== 'de') {
      applyLang(initial);
    } else {
      applyLang('de');
    }
  });
})();
