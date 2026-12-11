# Atlas — Assistant de Traitement Logique et d'Analyse Stratégique

Un assistant vocal temps réel inspiré de **J.A.R.V.I.S.**, créé par **Exaucé Jackson** et conçu en **Node.js + Web Audio HUD**. L'interface principale ne révèle pas le moteur utilisé ; les réglages techniques sont rangés dans les paramètres avancés.

## Lancement rapide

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
   - Synthèse vocale française via **Henri (`fr-FR-HenriNeural`)** en mode Pipeline; en mode navigateur, Atlas reprend la première voix française disponible du navigateur.
3. **Mode Navigateur Local (0 clé requise)** :
   - Utilise la reconnaissance vocale intégrée au navigateur + synthèse vocale + outils locaux (heure, météo, minuteurs, chronomètre, calculs, dé, pile ou face, tâches, mémoire).

## Outils intégrés d'Atlas

- **Météo en temps réel** (Open-Meteo, sans clé ; Brazzaville par défaut si la localisation de l’appareil n’est pas utilisée)
- **Accès Internet (recherche web & lecture de pages)** (`web_search` via Bing RSS / Google Actualités + `fetch_webpage` avec protection SSRF)
- **Heure du Congo et agenda** — l’horloge est synchronisée via les en-têtes HTTP de sources réseau indépendantes puis extrapolée avec une horloge monotone. Elle ne reprend jamais l’heure système erronée; sans synchronisation valide, l’heure est signalée indisponible. Le widget météo utilise la position de l’appareil avec l’autorisation du navigateur.
- **Recherche de connaissances** (Wikipédia FR, sans clé)
- **Mémoire persistante d’Atlas** (`data/memory.json`) — conserve les faits utiles à la continuité, avec un plafond de 300 éléments/256 Kio et un résumé de contexte limité; les souvenirs peuvent être mis à jour ou supprimés. Atlas n’explore pas la mémoire privée d’autres applications.
- **Gestionnaire de tâches & agenda** (`data/tasks.json`, `data/events.json`) — échéances, priorité, statut, rendez-vous et alerte minuteur. Les alertes de fin de minuteur sont visuelles uniquement; activez les notifications système dans l’outil Minuteur pour les recevoir hors de la page.
- **Fenêtres OUTILS dédiées** — minuteur, chronomètre au centième, calculatrice arithmétique sécurisée, enregistreur vocal, dé à six faces et pièce ont chacun leur fenêtre. Le dé et la pièce ont des animations de lancer et des résultats aléatoires; Atlas peut aussi les lancer à la voix. Fermeture manuelle ou automatique après cinq minutes sans interaction. Fermer pendant un enregistrement l’arrête et le sauvegarde localement.
- **Enregistreur vocal** — utilise le microphone après un clic explicite; lecture et téléchargement restent locaux au navigateur, sans téléversement audio.
- **Actions sur le PC Windows** — rechercher les applications du menu Démarrer, y compris les applications Microsoft Store, les lancer, inspecter leur fenêtre et saisir du texte ou activer des boutons accessibles explicitement nommés. Atlas n’exécute pas de commandes arbitraires pour lancer une application.
- **Échecs, dames internationales, morpion, puissance 4, bataille navale et démineur** — parties jouables à la voix ou directement depuis l’interface. Les navires adverses restent côté serveur; le démineur garantit un premier clic sûr.
- **Mode ambiance lounge** — éclairage tamisé animé et lancement de la musique dans un lecteur local (iTunes prioritaire) après approbation visible. Atlas ne choisit pas de musique et signale clairement les commandes de lecture indisponibles.
- **Atelier de code local** — analyse et modifications ciblées du workspace avec Ollama, accès limité aux fichiers texte du projet, secrets exclus et aucun code envoyé aux fournisseurs IA distants. Les modifications nécessitent une demande explicite; les scripts visibles demandent une confirmation avant lancement.
- **Espace visuel et documents** — prévisualisation locale d’images, PDF et vidéos, et affichage de vidéos YouTube explicitement fournies. L’analyse d’images et la rédaction de brouillons Word/Excel utilisent uniquement Ollama sur la machine. Les exports DOCX/XLSX sont générés localement; les valeurs Excel sont écrites comme cellules, jamais comme formules. Pour activer l’analyse et les brouillons, installe Ollama puis le modèle `qwen2.5vl:3b` (`ollama pull qwen2.5vl:3b`). Sans modèle installé, ces actions signalent clairement leur indisponibilité. La génération d’images n’est pas encore prise en charge.
- **WORLD SCOUT** — veille automatique sur les marchés publics, opportunités commerciales et économiques, idées légales de revenus et indicateurs boursiers. Les cotations restent en tête du widget; les pistes et leur synthèse défilent automatiquement. Atlas met en avant une piste à examiner; vérifiez les informations à la source.
- **WORLD LIVE** — fil international BBC trié automatiquement selon les signaux d’urgence et la fraîcheur; les titres et la synthèse défilent ensemble. Actualisation toutes les cinq minutes.
- **Proactivité** — Atlas peut proposer des pistes et prochaines étapes à partir du contexte et des flux affichés. Il ne réalise pas d'actions externes sans demande explicite.
- **Finances & projets** — budgets, trésorerie, dépenses, coûts, marges et scénarios; territoire de référence : République du Congo (Congo-Brazzaville), zone CEMAC/XAF. Atlas doit distinguer ce pays de la RDC, présenter ses hypothèses et ne pas inventer de taux ou de règles actuelles. Toute création/modification de tâches ou d’événements à partir d’un plan financier demande une confirmation.
- **Mode local** — heure, météo, calculs, tâches, mémoire, minuteurs, chronomètre, dé et pile ou face restent disponibles sans conversation IA

Au repos, l’interface se replie pour ne laisser visible que l’holoforme animé, son indicateur de veille et le copyright Exaucé Jackson en pied d’écran. Cliquez dessus, ou sélectionnez-le au clavier avec Entrée/Espace, pour activer Atlas : le tableau de bord se déploie progressivement. Après cinq minutes sans activité, Atlas se met automatiquement en veille, y compris si une session vocale est restée ouverte sans parole.

Si le navigateur a déjà accordé le microphone à Atlas, la veille mains libres s’arme automatiquement. Sinon, cliquez une fois sur l’holoforme et autorisez le micro : Atlas gardera ensuite la veille active pour les réveils suivants. Mots d’activation : « Atlas », « Hey Atlas », « Hello Atlas », « Bonjour Atlas », « Salut Atlas », « Coucou Atlas », « Wake Up Atlas », « Réveille-toi Atlas », « Lumo », « Hey Lumo », « Bonjour Lumo » et « Wake Up Daddy Shampoo ». Ils peuvent être dits seuls ou en adresse explicite au début d’une demande; une mention incidente n’active pas Atlas. Les bruits sans transcription reconnue ne déclenchent pas de réponse; une transcription reconnue n’est plus rejetée uniquement sur son score de confiance. Pour le rendormir, dites par exemple « mets-toi en veille », « bonne nuit Atlas », « arrête de m’écouter » ou « go to sleep ». Atlas salue vocalement après un réveil déclenché par la voix; une activation par clic ne déclenche pas de parole avant que vous lui parliez. Les alertes de minuteur restent silencieuses. Le navigateur doit rester ouvert; sa reconnaissance vocale peut traiter l’audio en ligne. Cliquez sur **MIC ON** pour désactiver la veille mains libres. La position météo nécessite aussi l’autorisation de localisation du navigateur; ses coordonnées servent à interroger Open-Meteo et ne sont pas enregistrées par Atlas.

OpenAI et Anthropic sont pris en charge comme fournisseurs conversationnels avec appels d’outils. Ajoutez `OPENAI_API_KEY` et/ou `ANTHROPIC_API_KEY` dans `.env` ou saisissez-les dans les réglages; les clés restent côté serveur et les réglages publics n’en affichent qu’un aperçu masqué. OpenAI peut également fournir la transcription serveur. Anthropic seul utilise la reconnaissance vocale du navigateur, sauf si un fournisseur de transcription est aussi configuré. Ces API peuvent facturer les requêtes selon votre compte.

Resend peut envoyer des e-mails texte si `RESEND_API_KEY` et une adresse expéditrice vérifiée `RESEND_FROM_EMAIL` sont configurées (dans `.env` ou les paramètres). Chaque envoi exige une approbation visible ponctuelle. Les scores de football et NBA sont disponibles à la demande via `FOOTBALL_DATA_API_KEY`, `THE_ODDS_API_KEY` et `BALLDONTLIE_API_KEY`; les données sont gardées en cache 90 secondes et les erreurs des fournisseurs sont signalées sans masquer les résultats des autres. Ces intégrations restent côté serveur et leurs clés sont masquées dans les paramètres.

ATLAS signifie « Assistant de Traitement Logique et d’Analyse Stratégique », indépendamment de la mythologie. Atlas utilise par défaut une adresse neutre et « vous ». Un nom facultatif peut être défini dans les paramètres. Dites « ouvre les outils » pour tout afficher, ou « ouvre le minuteur », « le chronomètre », « la calculatrice », « l’enregistreur vocal », « le dé » ou « pile ou face » pour n’ouvrir que l’outil voulu. « Lance le dé » et « pile ou face » donnent directement un résultat animé à la voix. « Démarre le chronomètre » et les commandes de minuteur sont disponibles à la voix; l’enregistreur demande toujours un clic explicite avant d’activer le microphone. Dites « retour à l’accueil » ou « reviens à l’holoforme » pour quitter un plateau.

L’atelier de code nécessite Ollama et le modèle local `qwen2.5-coder:3b` (`ollama pull qwen2.5-coder:3b`). Il n’accède qu’au projet Atlas ouvert dans ce workspace; `.env`, les secrets, `data/config.json`, les dépendances, les binaires et les liens symboliques sont exclus. L’éditeur actif et les modifications non enregistrées ne sont pas lus. Les scripts npm ne sont exécutés qu’après confirmation de leur commande exacte.

Le contrôle des applications s’appuie sur l’accessibilité Windows : une application doit exposer un titre de fenêtre et des noms de contrôles accessibles pour être pilotée. Les actions visent uniquement l’application demandée ; les boutons qui ne sont pas accessibles ou les interfaces protégées ne peuvent pas être automatisés.
