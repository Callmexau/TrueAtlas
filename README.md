# Atlas — Assistant de Traitement Logique et d'Analyse Stratégique

Un assistant vocal temps réel inspiré de **J.A.R.V.I.S.**, créé par **Exaucé Jackson L.** et conçu en **Node.js + Web Audio HUD**. L'interface principale ne révèle pas le moteur utilisé ; les réglages techniques sont rangés dans les paramètres avancés.

## Installation Windows en 1 clic (Testeurs MVP)

Téléchargez directement l’installateur unique depuis les Releases GitHub :
- **[Télécharger `Atlas-Setup.exe`](https://github.com/Callmexau/TrueAtlas/releases/latest/download/Atlas-Setup.exe)** *(installe automatiquement Node.js 24 portable et toutes les bibliothèques requises, crée le raccourci Bureau et lance l’assistant de configuration initiale)*.

## Lancement rapide (Développeurs)

```bash
npm install
npm start
```

Puis ouvre [http://localhost:3000](http://localhost:3000) dans Chrome ou Edge.

Le navigateur reçoit automatiquement une session locale HttpOnly; aucun code de jumelage n’est demandé au démarrage. Les hôtes et origines inattendus restent refusés. Pour protéger les paramètres et l’enregistrement des clés API, définis `ATLAS_SECURITY_CODE` dans ton fichier `.env` local (11 caractères minimum), puis redémarre Atlas. Le code est demandé à la main à l’ouverture des paramètres et le déverrouillage ne vit que dans la page courante. Sans code configuré, les paramètres restent verrouillés. Les actions qui ouvrent un dossier, lancent ou pilotent une application, ouvrent un site ou modifient une tâche/un rendez-vous exigent une approbation visible et expirent sans réponse.

## Modes vocaux disponibles

1. **Gemini Live (Natif Temps Réel — Recommandé)** :
   - Audio bidirectionnel ultra-fluide avec interruption vocale naturelle (*barge-in*).
   - Nécessite une clé gratuite Google AI Studio (`https://aistudio.google.com/apikey`), à coller directement dans **Paramètres & Clés API** (ou dans `.env`).
2. **Pipeline Hybride (Groq Whisper + LLM + Edge Neural TTS)** :
   - Détection automatique de parole (mains libres), transcription et conversation avec choix de fournisseurs : Groq, Gemini, OpenAI, Anthropic, Mistral ou OpenRouter.
   - La transcription peut utiliser **whisper.cpp en local**; l’audio reste sur le PC.
   - Synthèse vocale française via **Henri (`fr-FR-HenriNeural`)** en mode Pipeline; en mode navigateur, Atlas reprend la première voix française disponible du navigateur.
3. **Mode Navigateur Local (0 clé requise)** :
   - Utilise la reconnaissance vocale intégrée au navigateur + synthèse vocale + outils locaux (heure, météo, minuteurs, chronomètre, calculs, dé, pile ou face, tâches, mémoire). Selon le navigateur, sa reconnaissance vocale peut nécessiter Internet.

### Reconnaissance vocale locale avec whisper.cpp

Installez [whisper.cpp](https://github.com/ggml-org/whisper.cpp) et téléchargez un modèle **multilingue** (par exemple `ggml-small.bin`) avant de passer hors ligne. Dans `.env`, renseignez les chemins vers `whisper-cli.exe` et le modèle :

```env
ATLAS_STT_PROVIDER=local
ATLAS_WHISPER_CPP_PATH=C:\tools\whisper.cpp\build\bin\Release\whisper-cli.exe
ATLAS_WHISPER_MODEL_PATH=C:\tools\whisper.cpp\models\ggml-small.bin
```

Redémarrez Atlas après toute modification des chemins dans `.env`.

Le choix peut également être réglé dans **Paramètres avancés → Reconnaissance vocale** :
- `auto` utilise whisper.cpp si l’exécutable et le modèle sont détectés; sinon, les fournisseurs de transcription configurés restent disponibles.
- `local` utilise exclusivement whisper.cpp et échoue explicitement s’il n’est pas prêt; l’audio n’est jamais envoyé en repli vers une API.
- `cloud` conserve la transcription actuelle par API.

Le mode local utilise la détection de parole et la transcription WAV sur le serveur Atlas. En veille, la détection locale réveille Atlas dès qu’une voix est détectée, sans filtrer un mot-clé; les mots de réveil précis ne sont pas disponibles hors ligne. La transcription reste locale, mais le texte reconnu peut encore être transmis au fournisseur conversationnel configuré. Pour garder aussi les échanges texte sur le PC, n’activez pas de fournisseur conversationnel distant.

## Outils intégrés d'Atlas

- **Météo en temps réel** (Open-Meteo, sans clé ; Brazzaville par défaut si la localisation de l’appareil n’est pas utilisée)
- **Accès Internet (recherche web & lecture de pages)** (`web_search` via Bing RSS / Google Actualités + `fetch_webpage` avec protection SSRF)
- **Heure du Congo et agenda** — l’horloge est synchronisée via les en-têtes HTTP de sources réseau indépendantes puis extrapolée avec une horloge monotone. Elle ne reprend jamais l’heure système erronée; sans synchronisation valide, l’heure est signalée indisponible. Le widget météo utilise la position de l’appareil avec l’autorisation du navigateur.
- **Recherche de connaissances** (Wikipédia FR, sans clé)
- **Mémoire persistante d’Atlas** (`data/memory.json`) — conserve les faits utiles à la continuité, avec un plafond de 300 éléments/256 Kio et un résumé de contexte limité; les souvenirs peuvent être mis à jour ou supprimés. Atlas n’explore pas la mémoire privée d’autres applications.
- **Gestionnaire de tâches & agenda** (`data/tasks.json`, `data/events.json`) — échéances, priorité, statut, rendez-vous et alerte minuteur. Les alertes de fin de minuteur sont visuelles uniquement; activez les notifications système dans l’outil Minuteur pour les recevoir hors de la page.
- **Menu Atlas** — le bouton MENU de la navbar donne accès au minuteur, chronomètre, calculatrice, enregistreur, dé, pièce, espace visuel, documents, atelier de code, cartographie cognitive et à tous les jeux.
- **Fenêtres OUTILS dédiées** — minuteur, chronomètre au centième, calculatrice arithmétique sécurisée, enregistreur vocal, dé à six faces et pièce ont chacun leur fenêtre. Le dé et la pièce ont des animations de lancer et des résultats aléatoires; Atlas peut aussi les lancer à la voix. Fermeture manuelle ou automatique après cinq minutes sans interaction. Fermer pendant un enregistrement l’arrête et le sauvegarde localement.
- **Enregistreur vocal** — utilise le microphone après un clic explicite; lecture et téléchargement restent locaux au navigateur, sans téléversement audio.
- **Actions sur le PC Windows** — rechercher les applications du menu Démarrer, y compris les applications Microsoft Store, les lancer, inspecter leur fenêtre et saisir du texte ou activer des boutons accessibles explicitement nommés. Atlas n’exécute pas de commandes arbitraires pour lancer une application.
- **Échecs, dames internationales, morpion, puissance 4, bataille navale et démineur** — accessibles depuis le menu MENU, ces parties sont jouables à la voix ou directement depuis l’interface. Les navires adverses restent côté serveur; le démineur garantit un premier clic sûr.
- **Mode ambiance lounge** — éclairage tamisé animé et lancement de la musique dans un lecteur local (iTunes prioritaire) après approbation visible. Atlas ne choisit pas de musique et signale clairement les commandes de lecture indisponibles.
- **Atelier de code local** — analyse et modifications ciblées du workspace avec Ollama, accès limité aux fichiers texte du projet, secrets exclus et aucun code envoyé aux fournisseurs IA distants. Les modifications nécessitent une demande explicite; les scripts visibles demandent une confirmation avant lancement.
- **Espace visuel et documents** — prévisualisation locale d’images, PDF et vidéos, et affichage de vidéos YouTube explicitement fournies. L’analyse d’images et la rédaction de brouillons Word/Excel utilisent uniquement Ollama sur la machine. Les exports DOCX/XLSX sont générés localement; les valeurs Excel sont écrites comme cellules, jamais comme formules. Le convertisseur accepte PDF vers Word, Word vers PDF et Excel vers PDF; les fichiers (10 Mo maximum) sont traités en mémoire sur le serveur local, sans envoi à une IA. La conversion PDF/Word récupère le texte et celle d’Excel ses tableaux; la mise en page, les images, les formules sans résultat calculé et les PDF scannés sans couche texte ne sont pas conservés ou pris en charge. Pour activer l’analyse et les brouillons, installe Ollama puis le modèle `qwen2.5vl:3b` (`ollama pull qwen2.5vl:3b`). Sans modèle installé, ces actions signalent clairement leur indisponibilité. La génération d’images n’est pas encore prise en charge.
- **Cartographie cognitive visuelle** — crée des cartes mentales, relie des connaissances, explore une stratégie (obstacles, opportunités et scénarios) ou visualise un projet (modules, dépendances, tâches et jalons). La carte SVG est interactive : sélection des nœuds, détails, zoom et recommandations concrètes. Ouvre-la depuis la navbar ou dis « crée une carte mentale sur … » / « ouvre une carte stratégique sur … ». Atlas utilise le fournisseur IA configuré, avec Ollama en solution locale si disponible. Seuls le sujet et le contexte saisis sont transmis à l’IA; les souvenirs, tâches et événements locaux ne sont ajoutés qu’après activation explicite de l’option dédiée en mode Connaissances. Atlas ne lit pas automatiquement le workspace pour cartographier un projet.
- **WORLD SCOUT** — veille automatique sur les marchés publics, opportunités commerciales et économiques, idées légales de revenus et cotations du CAC 40, S&P 500, EUR/USD et du contrat à terme sur l’or (USD/once troy). Les cartes affichent valeur, variation et horodatage de la dernière cotation Yahoo Finance; ces cours indicatifs peuvent être retardés ou figés à la clôture. Les pistes et leur synthèse défilent automatiquement. Atlas met en avant une piste à examiner; vérifiez les informations à la source.
- **Convertisseur de devises** — demandez par exemple « Convertis 100 EUR en XAF ». Atlas récupère le dernier cours Yahoo Finance disponible, indique son horodatage et précise que le taux est indicatif. La conversion nécessite Internet et les paires non disponibles auprès du fournisseur sont signalées.
- **WORLD LIVE** — fil international BBC trié automatiquement selon les signaux d’urgence et la fraîcheur; les titres et la synthèse défilent ensemble. Actualisation toutes les cinq minutes.
- **Proactivité** — Atlas peut proposer des pistes et prochaines étapes à partir du contexte et des flux affichés. Il ne réalise pas d'actions externes sans demande explicite.
- **Finances & projets** — budgets, trésorerie, dépenses, coûts, marges et scénarios; territoire de référence : République du Congo (Congo-Brazzaville), zone CEMAC/XAF. Atlas doit distinguer ce pays de la RDC, présenter ses hypothèses et ne pas inventer de taux ou de règles actuelles. Toute création/modification de tâches ou d’événements à partir d’un plan financier demande une confirmation.
- **Mode local** — heure, météo, calculs, tâches, mémoire, minuteurs, chronomètre, dé et pile ou face restent disponibles sans conversation IA

Au repos, l’interface se replie pour ne laisser visible que l’holoforme animé, son indicateur de veille et le copyright Exaucé Jackson L. en pied d’écran. Cliquez dessus, ou sélectionnez-le au clavier avec Entrée/Espace, pour activer Atlas : le tableau de bord se déploie progressivement. Après cinq minutes sans activité, Atlas se met automatiquement en veille, y compris si une session vocale est restée ouverte sans parole.

Si le navigateur a déjà accordé le microphone à Atlas, la veille mains libres s’arme automatiquement. Sinon, cliquez une fois sur l’holoforme et autorisez le micro : Atlas gardera ensuite la veille active pour les réveils suivants. Mots d’activation : « Atlas », « Hey Atlas », « Hello Atlas », « Bonjour Atlas », « Salut Atlas », « Coucou Atlas », « Wake Up Atlas », « Réveille-toi Atlas », « Lumo », « Hey Lumo », « Bonjour Lumo » et « Wake Up Daddy Shampoo ». Ils peuvent être dits seuls ou en adresse explicite au début d’une demande; une mention incidente n’active pas Atlas. Les bruits sans transcription reconnue ne déclenchent pas de réponse; une transcription reconnue n’est plus rejetée uniquement sur son score de confiance. Pour le rendormir, dites par exemple « mets-toi en veille », « bonne nuit Atlas », « arrête de m’écouter » ou « go to sleep ». Atlas salue vocalement après un réveil déclenché par la voix; une activation par clic ne déclenche pas de parole avant que vous lui parliez. Les alertes de minuteur restent silencieuses. Le navigateur doit rester ouvert; sa reconnaissance vocale peut traiter l’audio en ligne. Cliquez sur **MIC ON** pour désactiver la veille mains libres. La position météo nécessite aussi l’autorisation de localisation du navigateur; ses coordonnées servent à interroger Open-Meteo et ne sont pas enregistrées par Atlas.

OpenAI et Anthropic sont pris en charge comme fournisseurs conversationnels avec appels d’outils. Ajoutez `OPENAI_API_KEY` et/ou `ANTHROPIC_API_KEY` dans `.env` ou saisissez-les dans les réglages; les clés restent côté serveur et les réglages publics n’en affichent qu’un aperçu masqué. OpenAI peut également fournir la transcription serveur. Anthropic seul utilise la reconnaissance vocale du navigateur, sauf si un fournisseur de transcription est aussi configuré. Ces API peuvent facturer les requêtes selon votre compte.

Resend peut envoyer des e-mails texte si `RESEND_API_KEY` et une adresse expéditrice vérifiée `RESEND_FROM_EMAIL` sont configurées (dans `.env` ou les paramètres). Chaque envoi exige une approbation visible ponctuelle. Les scores de football et NBA sont disponibles à la demande via `FOOTBALL_DATA_API_KEY`, `THE_ODDS_API_KEY` et `BALLDONTLIE_API_KEY`; les données sont gardées en cache 90 secondes et les erreurs des fournisseurs sont signalées sans masquer les résultats des autres. Ces intégrations restent côté serveur et leurs clés sont masquées dans les paramètres.

ATLAS signifie « Assistant de Traitement Logique et d’Analyse Stratégique », indépendamment de la mythologie. Atlas utilise par défaut une adresse neutre et « vous ». Un nom facultatif peut être défini dans les paramètres. Dites « ouvre les outils » pour tout afficher, ou « ouvre le minuteur », « le chronomètre », « la calculatrice », « l’enregistreur vocal », « le dé » ou « pile ou face » pour n’ouvrir que l’outil voulu. « Lance le dé » et « pile ou face » donnent directement un résultat animé à la voix. « Démarre le chronomètre » et les commandes de minuteur sont disponibles à la voix; l’enregistreur demande toujours un clic explicite avant d’activer le microphone. Dites « retour à l’accueil » ou « reviens à l’holoforme » pour quitter un plateau.

L’atelier de code nécessite Ollama et le modèle local `qwen2.5-coder:3b` (`ollama pull qwen2.5-coder:3b`). Il n’accède qu’au projet Atlas ouvert dans ce workspace; `.env`, les secrets, `data/config.json`, les dépendances, les binaires et les liens symboliques sont exclus. L’éditeur actif et les modifications non enregistrées ne sont pas lus. Les scripts npm ne sont exécutés qu’après confirmation de leur commande exacte.

Le contrôle des applications s’appuie sur l’accessibilité Windows : une application doit exposer un titre de fenêtre et des noms de contrôles accessibles pour être pilotée. Les actions visent uniquement l’application demandée ; les boutons qui ne sont pas accessibles ou les interfaces protégées ne peuvent pas être automatisés.
