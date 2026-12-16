# Politique de Confidentialité et de Protection des Données — A.T.L.A.S.

*Dernière mise à jour : 16 décembre 2026 — Version : `1.0-mvp`*

## 1. Principe général : architecture locale (« Local-First »)
A.T.L.A.S. a été conçu pour fonctionner **directement sur votre ordinateur**.  
**L’éditeur (Exaucé Jackson L. — `exaucejacksonl@gmail.com`) ne collecte, ne reçoit ni ne stocke aucune de vos données personnelles sur un serveur central**, ni vos échanges vocaux/textuels, ni vos clés API, ni votre mémoire locale, ni vos fichiers.

## 2. Données stockées localement sur votre machine
Toutes les données persistantes d’A.T.L.A.S. sont enregistrées exclusivement dans votre dossier local utilisateur (par défaut `%LocalAppData%\Atlas\data`, ou `./data` en mode développement) :
- **Configuration et clés API (`config.json`, `.vault.key`)** : les clés API saisies sont chiffrées au repos par **AES-256-GCM** à l’aide d’une clé locale propre à votre installation.
- **Accès de sécurité (`security.json`)** : votre code de sécurité personnel est conservé uniquement sous forme d’empreinte cryptographique à sens unique (`scrypt` avec sel aléatoire), accompagnée de la preuve horodatée d’acceptation des documents légaux.
- **Mémoire, tâches, agenda, finances et jeux (`memory.json`, `tasks.json`, `events.json`, `finance.json`, `chess.json`, `checkers.json`)** : conservés localement. Un filtre automatique refuse le stockage en mémoire persistante de secrets détectés (clés API, numéros de carte bancaire, IBAN ou mots de passe explicites).
- **Journal d’activité et permissions (`audit.jsonl`, `permissions.json`, `emergency.json`)** : les actions sensibles sont journalisées localement avec masquage des données sensibles et chaînage cryptographique SHA-256 permettant de vérifier l’intégrité du journal.

## 3. Flux vers des services tiers (uniquement selon votre configuration)
Lorsque vous utilisez des fonctionnalités connectées, vos requêtes transitent directement depuis votre PC vers les fournisseurs concernés, soumis à leurs propres politiques de confidentialité :
- **Voix et Intelligence Artificielle** *(si vous renseignez vos propres clés)* : Google AI Studio / Gemini, Groq, OpenAI, Anthropic, Mistral AI, OpenRouter. Si vous utilisez uniquement **Ollama** + **whisper.cpp** (ou le mode Navigateur sans clé cloud), le traitement IA reste sur votre PC *(attention : la reconnaissance vocale intégrée de certains navigateurs comme Chrome ou Edge peut elle-même contacter les serveurs de Google ou Microsoft)*.
- **Synthèse vocale** : Microsoft Edge Neural TTS (`msedge-tts`) ou Gemini TTS en secours.
- **Informations publiques & outils** : Open-Meteo (coordonnées météo), Bing RSS / Google News RSS / BBC News / Wikipedia (recherches et actualités), Yahoo Finance (devises et cotations), Resend (e-mails explicitement approuvés), APIs sportives (si clés renseignées).

## 4. Autorisations système (Microphone, Caméra, Géolocalisation)
- **Microphone** : utilisé uniquement lorsque vous activez l’écoute vocale ou l’enregistreur vocal. Les enregistrements réalisés via l’outil *Enregistreur vocal* restent dans votre navigateur sans envoi serveur.
- **Géolocalisation** : demandée uniquement via l’autorisation du navigateur pour afficher la météo locale (à défaut, la météo de Brazzaville est utilisée).
- **Système de fichiers & applications** : A.T.L.A.S. n’accède à vos dossiers, applications ou documents convertis qu’à votre demande explicite et après confirmation humaine pour les actions système.

## 5. Vos droits, maîtrise et suppression des données
Parce que toutes les données résident sur votre poste :
- Vous pouvez consulter votre journal d’activité dans le **Centre de Sécurité**, modifier ou oublier des souvenirs à tout moment, et révoquer une machine connectée.
- Vous pouvez modifier ou supprimer vos clés API à tout moment dans **Paramètres**.
- Lors de la désinstallation via le raccourci **Désinstaller Atlas**, vous pouvez choisir de supprimer définitivement l’intégralité du dossier de données local (`%LocalAppData%\Atlas\data`).
