# État — Conversations – portraits des PNJ

## Fait (v1.0.0)
- État partagé dans un réglage monde `state` (active, title, era, speaker, participants[]) : onChange → Stage.render() chez chaque client, pas besoin de socket.
- Stage : <section id="cnv-stage"> ajoutée au body, haut ou bas, taille réglable, réductible ; clic MJ = donner la parole.
- ManagerApp (ApplicationV2) : dépôt Actor / Token / Folder, jetons sélectionnés, nom / rôle / image (FilePicker), masque, invisible, ordre, présélections (réglage monde `presets`).
- Raccourcis : Maj + Numpad1-9, Maj + Numpad0, Maj + NumpadDecimal.
- Orateur automatique : hook createChatMessage exécuté par le MJ actif (speaker.actor ou alias).
- Thèmes 1933 / moderne ; « auto » lit coc7-bascule-epoque.currentEra.

## À tester (Foundry 14.368)
- Côté joueur : apparition, noms masqués, participants cachés, réduction.
- Orateur au clic, au clavier (AZERTY, pavé numérique), via le chat.
- Présélections : enregistrer, charger, supprimer.
- Position en haut : chevauchement éventuel avec la navigation des scènes.

## v1.3.0 (13/11/2026) — voix des joueurs
- Halo local `cnv-talking` (couleur du joueur, barres animées) sur chaque client, via `changeSpeakingStatus` de Speaking Status ; s'éteint 400 ms après la fin du son.
- `voiceTake` : le portrait en avant ne change qu'après `voiceHold` (1,5 s) et jamais tant que l'orateur actuel parle encore ; l'attente se refait toutes les 300 ms.
- Réglages monde : `voiceMode` (both / halo), `voiceStart` (450 ms), `voiceHold` (1,5 s).
- Testé en simulation (node) : A prend la parole à 0,45 s, B en même temps attend que A se taise, un bruit de 200 ms ne change rien. À tester en vrai avec plusieurs joueurs au micro.

## v1.3.1 (05/12/2026)
- Nouvelle fonction `api.nouvelle(acteurs)` : démarre une conversation avec ces participants seulement (remplace les précédents). Utilisée par le bouton « Lancer la conversation » de la Régie du Gardien 0.5.0.

## 1.4.0 — investigateurs prêts à cocher (2026-12-05)
- Fenêtre « Conversation » (Gardien) : nouvelle section **Investigateurs** listant les personnages des joueurs de l'époque en cours (réglage de coc7-bascule-epoque `characters[joueur][époque]`, sinon acteurs `character` possédés par un joueur, filtrés par le drapeau d'époque `coc7-luck-tracker.era`).
- Un clic sur une pastille ajoute ou retire l'investigateur ; doré + ✓ = dans la conversation ; liseré vert = joueur connecté ; info-bulle « joué par … ».
- Bouton « Les présents » : ajoute d'un coup les investigateurs des joueurs connectés.
- La zone de dépôt reste pour les PNJ (acteurs, jetons, dossiers).
- Testé dans FoundyTest (s-conv-investigateurs : liste de 7, clic ajoute / retire, « Les présents », lisibilité, mise en page).
