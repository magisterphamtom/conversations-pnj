/**
 * Conversations — portraits des PNJ
 * Le Gardien choisit les participants d'une conversation ; leurs portraits s'affichent chez toute la table,
 * et celui qui parle est mis en avant (au clic, au clavier, ou automatiquement quand il parle dans le chat).
 * Inspiré de ConversationHUD (Saervicus), réécrit pour Foundry v13 / v14.
 * magisterphamtom — MIT
 */

const ID = "conversations-pnj";
const MAX_KEYS = 9;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => foundry.utils.randomID(8);
const active = (id) => !!game.modules.get(id)?.active;
const clone = (o) => foundry.utils.deepClone(o);

/* ================================================================== */
/*  État partagé (réglage monde : chaque client est prévenu)           */
/* ================================================================== */

const EMPTY = { active: false, title: "", era: "auto", speaker: null, participants: [] };

function getState() {
  const s = game.settings.get(ID, "state");
  return { ...clone(EMPTY), ...(s ?? {}), participants: Array.isArray(s?.participants) ? clone(s.participants) : [] };
}

async function setState(patch) {
  if (!game.user.isGM) return;
  const next = { ...getState(), ...patch };
  await game.settings.set(ID, "state", next);
  return next;
}

/** Le thème : choix de la conversation, sinon époque de la Bascule, sinon réglage par défaut. */
function eraOf(state) {
  if (state.era === "1933" || state.era === "modern") return state.era;
  if (active("coc7-bascule-epoque")) {
    const e = game.settings.get("coc7-bascule-epoque", "currentEra");
    if (e === "1933" || e === "modern") return e;
  }
  return game.settings.get(ID, "defaultEra");
}

/* ================================================================== */
/*  Réglages et raccourcis                                             */
/* ================================================================== */

Hooks.once("init", () => {
  game.settings.register(ID, "state", {
    scope: "world", config: false, type: Object, default: clone(EMPTY),
    onChange: () => { Stage.render(); ManagerApp.instance?.render(); }
  });
  game.settings.register(ID, "presets", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => ManagerApp.instance?.render()
  });
  game.settings.register(ID, "defaultEra", {
    name: "Thème par défaut",
    hint: "Utilisé quand la conversation est en « automatique » et que le module Bascule d'époque n'est pas actif.",
    scope: "world", config: true, type: String,
    choices: { "1933": "Années 30 (Art Déco noir et or)", modern: "Moderne (écran polaire)" },
    default: "1933", onChange: () => Stage.render()
  });
  game.settings.register(ID, "autoSpeaker", {
    name: "Orateur automatique",
    hint: "Quand un message du chat est envoyé au nom d'un participant, il devient l'orateur.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(ID, "voiceSpeaker", {
    name: "Orateur à la voix (Speaking Status)",
    hint: "Quand un joueur parle dans son micro, le portrait de son investigateur s'avance automatiquement. Nécessite le module Speaking Status, micro activé chez le joueur.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(ID, "voiceMode", {
    name: "Voix : que fait la parole des joueurs ?",
    hint: "Dans tous les cas, un halo coloré (couleur du joueur) s'allume sur le portrait de chaque joueur qui parle, même si plusieurs parlent en même temps.",
    scope: "world", config: true, type: String,
    choices: { both: "Halo + portrait mis en avant (stable)", halo: "Halo seulement (le Gardien garde la mise en avant)" },
    default: "both"
  });
  game.settings.register(ID, "voiceStart", {
    name: "Voix : durée avant de prendre la parole (ms)",
    hint: "Il faut parler aussi longtemps pour que le portrait passe en avant. Plus c'est long, moins les petits bruits comptent.",
    scope: "world", config: true, type: Number,
    range: { min: 200, max: 1000, step: 50 }, default: 450
  });
  game.settings.register(ID, "voiceHold", {
    name: "Voix : durée minimale d'un portrait en avant (s)",
    hint: "Le portrait en avant ne change pas avant ce délai, et pas tant que celui qui le tient parle encore. Évite le va-et-vient quand on se coupe la parole.",
    scope: "world", config: true, type: Number,
    range: { min: 0, max: 5, step: 0.5 }, default: 1.5
  });
  game.settings.register(ID, "voiceRelease", {
    name: "Quand le joueur se tait",
    hint: "Ce que devient la mise en avant quelques instants après la fin de sa phrase.",
    scope: "world", config: true, type: String,
    choices: { stay: "Son portrait reste en avant", previous: "Retour à l'orateur précédent", none: "Plus personne en avant" },
    default: "stay"
  });
  game.settings.register(ID, "gmVoice", {
    name: "La voix du Gardien ramène le PNJ",
    hint: "Quand le Gardien parle dans son micro, le dernier PNJ qui avait la parole revient en avant.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(ID, "position", {
    name: "Position des portraits",
    hint: "Pour vous seulement.",
    scope: "client", config: true, type: String,
    choices: { top: "En haut de l'écran", bottom: "En bas de l'écran", free: "Libre (fenêtre à déplacer où vous voulez)" },
    default: "top", onChange: () => Stage.render()
  });
  game.settings.register(ID, "size", {
    name: "Taille des portraits",
    hint: "Pour vous seulement.",
    scope: "client", config: true, type: Number,
    range: { min: 70, max: 200, step: 10 }, default: 120, onChange: () => Stage.render()
  });
  game.settings.register(ID, "collapsed", { scope: "client", config: false, type: Boolean, default: false });
  game.settings.register(ID, "freePos", { scope: "client", config: false, type: Object, default: { left: null, top: null } });

  // Raccourcis : Maj + pavé numérique 1-9 = orateur, Maj + 0 = personne
  for (let i = 1; i <= MAX_KEYS; i++) {
    game.keybindings.register(ID, `speaker${i}`, {
      name: `Conversation : participant ${i} prend la parole`,
      editable: [{ key: `Numpad${i}`, modifiers: ["Shift"] }],
      restricted: true,
      onDown: () => { setSpeakerByIndex(i - 1); return true; }
    });
  }
  game.keybindings.register(ID, "speakerNone", {
    name: "Conversation : personne ne parle",
    editable: [{ key: "Numpad0", modifiers: ["Shift"] }],
    restricted: true,
    onDown: () => { setSpeaker(null); return true; }
  });
  game.keybindings.register(ID, "toggleManager", {
    name: "Conversation : ouvrir / fermer la fenêtre du Gardien",
    editable: [{ key: "NumpadDecimal", modifiers: ["Shift"] }],
    restricted: true,
    onDown: () => { ManagerApp.toggle(); return true; }
  });
});

Hooks.once("ready", () => {
  Stage.render();
  window.addEventListener("resize", foundry.utils.debounce(() => Stage.clamp(), 200));
  const mod = game.modules.get(ID);
  if (mod) mod.api = { open: () => ManagerApp.toggle(), start, stop, setSpeaker, addActors, nouvelle, state: getState };
});

/* ================================================================== */
/*  Actions                                                            */
/* ================================================================== */

function participantFrom(doc) {
  const actor = doc?.actor ?? (doc instanceof Actor ? doc : null);
  const token = doc?.document ?? (doc instanceof TokenDocument ? doc : null);
  const src = actor ?? token;
  if (!src) return null;
  return {
    id: uid(),
    actorUuid: actor?.uuid ?? null,
    actorId: actor?.id ?? null,
    name: token?.name ?? actor?.name ?? "?",
    img: actor?.img && !actor.img.includes("mystery-man") ? actor.img : (token?.texture?.src ?? actor?.img ?? "icons/svg/mystery-man.svg"),
    subtitle: "",
    hidden: false,
    unknown: false
  };
}

async function addActors(docs) {
  const state = getState();
  const known = new Set(state.participants.map((p) => p.actorUuid).filter(Boolean));
  let added = 0;
  for (const d of docs) {
    const p = participantFrom(d);
    if (!p || (p.actorUuid && known.has(p.actorUuid))) continue;
    state.participants.push(p);
    if (p.actorUuid) known.add(p.actorUuid);
    added++;
  }
  if (added) await setState({ participants: state.participants });
  return added;
}

async function setSpeaker(id) {
  const state = getState();
  if (!game.user.isGM || !state.active) return;
  if (id && !state.participants.some((p) => p.id === id)) return;
  await setState({ speaker: state.speaker === id ? null : id });
}

function setSpeakerByIndex(i) {
  const visible = getState().participants;
  if (visible[i]) setSpeaker(visible[i].id);
}

/** Nouvelle conversation avec ces participants seulement (remplace les précédents) et la démarre. Utilisée par la Régie du Gardien. */
async function nouvelle(docs) {
  const participants = []; const vus = new Set();
  for (const d of docs ?? []) { const p = participantFrom(d); if (!p || (p.actorUuid && vus.has(p.actorUuid))) continue; participants.push(p); if (p.actorUuid) vus.add(p.actorUuid); }
  if (!participants.length) return ui.notifications.warn("Aucun participant pour la conversation.");
  await setState({ participants, active: true, speaker: null });
  if (game.settings.get(ID, "collapsed")) await game.settings.set(ID, "collapsed", false);
  return participants.length;
}

async function start() {
  const state = getState();
  if (!state.participants.length) return ui.notifications.warn("Ajoutez au moins un participant à la conversation.");
  await setState({ active: true, speaker: null });
  if (game.settings.get(ID, "collapsed")) await game.settings.set(ID, "collapsed", false);
}

async function stop() {
  await setState({ active: false, speaker: null });
}

/* Orateur automatique quand un participant parle dans le chat */
Hooks.on("createChatMessage", (msg) => {
  try {
    if (!game.users.activeGM?.isSelf) return;
    if (!game.settings.get(ID, "autoSpeaker")) return;
    const state = getState();
    if (!state.active) return;
    const actorId = msg.speaker?.actor;
    const alias = msg.speaker?.alias;
    const p = state.participants.find((x) => (actorId && x.actorId === actorId) || (!actorId && alias && x.name === alias));
    if (p && state.speaker !== p.id) setState({ speaker: p.id });
  } catch (err) {
    console.error(`${ID} | orateur automatique`, err);
  }
});

/* ================================================================== */
/*  Orateur à la voix (signal « changeSpeakingStatus » de Speaking Status) */
/* ================================================================== */

const VOICE_RELEASE_MS = 1500;
const VOICE_HALO_OFF_MS = 400;   // le halo s'éteint un instant après la fin du son (évite le scintillement)
const voice = {
  timers: new Map(), prev: null, lastNpc: null,
  speaking: new Set(),            // ids des utilisateurs qui parlent en ce moment
  talking: new Map(),             // id du participant -> couleur du halo (local, tous clients)
  haloTimers: new Map(),
  lastSwitch: 0, cur: null
};
const startMs = () => game.settings.get(ID, "voiceStart");

/** Le participant qui représente ce joueur : son personnage, sinon un acteur dont il est propriétaire. */
function participantForUser(user, state) {
  if (!user || user.isGM) return null;
  const charId = user.character?.id;
  return state.participants.find((p) => charId && p.actorId === charId)
    ?? state.participants.find((p) => p.actorId && game.actors.get(p.actorId)?.testUserPermission(user, "OWNER"));
}

function isPlayerParticipant(id, state) {
  const p = state.participants.find((x) => x.id === id);
  const actor = p?.actorId ? game.actors.get(p.actorId) : null;
  return !!actor?.hasPlayerOwner;
}

function voiceLater(userId, ms, fn) {
  clearTimeout(voice.timers.get(userId));
  voice.timers.set(userId, setTimeout(() => { voice.timers.delete(userId); fn(); }, ms));
}

/** Le joueur propriétaire du participant (ou null). */
function userOfParticipant(pid, state) {
  return game.users.find((u) => !u.isGM && participantForUser(u, state)?.id === pid) ?? null;
}

/** Halo « parle » : purement local, sur chaque client, rien n'est envoyé. */
function applyTalking(pid) {
  const fig = document.querySelector(`#cnv-stage .cnv-p[data-id="${pid}"]`);
  if (!fig) return;
  const on = voice.talking.has(pid);
  fig.classList.toggle("cnv-talking", on);
  if (on) fig.style.setProperty("--cnv-voice", voice.talking.get(pid) || "#7bd88f");
}

function setTalking(user, speaking) {
  try {
    if (!user || user.isGM) return;
    const p = participantForUser(user, getState());
    if (!p) return;
    clearTimeout(voice.haloTimers.get(p.id));
    if (speaking) {
      voice.haloTimers.delete(p.id);
      voice.talking.set(p.id, user.color?.css ?? "#7bd88f");
      applyTalking(p.id);
    } else {
      voice.haloTimers.set(p.id, setTimeout(() => {
        voice.haloTimers.delete(p.id);
        voice.talking.delete(p.id);
        applyTalking(p.id);
      }, VOICE_HALO_OFF_MS));
    }
  } catch (err) {
    console.error(`${ID} | halo de voix`, err);
  }
}

/** Prend la parole à la voix, sans faire sauter le portrait en avant : délai minimal, et pas tant que l'orateur actuel parle encore. */
function voiceTake(userId) {
  const s = getState();
  const user = game.users.get(userId);
  if (!s.active || !user || !voice.speaking.has(userId)) return;
  const p = participantForUser(user, s);
  if (!p || s.speaker === p.id) return;
  const wait = voice.lastSwitch + game.settings.get(ID, "voiceHold") * 1000 - Date.now();
  const cur = s.speaker && isPlayerParticipant(s.speaker, s) ? userOfParticipant(s.speaker, s) : null;
  const curTalking = !!cur && cur.id !== userId && voice.speaking.has(cur.id);
  if (wait > 0 || curTalking) return voiceLater(userId, Math.max(wait, 300), () => voiceTake(userId));
  if (!isPlayerParticipant(s.speaker, s)) voice.prev = s.speaker;
  voice.lastSwitch = Date.now();
  setState({ speaker: p.id });
}

Hooks.on("changeSpeakingStatus", (user, speaking) => {
  if (user) { if (speaking) voice.speaking.add(user.id); else voice.speaking.delete(user.id); }
  setTalking(user, speaking);   // halo : sur tous les clients
  try {
    if (!game.users.activeGM?.isSelf) return;   // un seul client (le Gardien actif) décide
    if (!user) return;
    const state = getState();
    if (!state.active) return;

    // Le Gardien parle : le dernier PNJ revient en avant
    if (user.isGM) {
      if (!speaking || !game.settings.get(ID, "gmVoice")) return clearTimeout(voice.timers.get(user.id));
      return voiceLater(user.id, startMs(), () => {
        const s = getState();
        const npc = voice.lastNpc;
        if (!s.active || !npc || s.speaker === npc || !s.participants.some((p) => p.id === npc)) return;
        if (!isPlayerParticipant(s.speaker, s)) return; // un PNJ a déjà la parole : on n'y touche pas
        setState({ speaker: npc });
      });
    }

    if (!game.settings.get(ID, "voiceSpeaker")) return;
    if (game.settings.get(ID, "voiceMode") === "halo") return;   // halo seulement : le Gardien garde la main
    const p = participantForUser(user, state);
    if (!p) return;

    if (speaking) {
      voiceLater(user.id, startMs(), () => voiceTake(user.id));
    } else {
      const mode = game.settings.get(ID, "voiceRelease");
      if (mode === "stay") return clearTimeout(voice.timers.get(user.id));
      voiceLater(user.id, VOICE_RELEASE_MS, () => {
        const s = getState();
        if (s.speaker !== p.id) return;
        const back = mode === "previous" && s.participants.some((x) => x.id === voice.prev) ? voice.prev : null;
        setState({ speaker: back });
      });
    }
  } catch (err) {
    console.error(`${ID} | orateur à la voix`, err);
  }
});

/* Mémorise le dernier PNJ qui a eu la parole (pour la voix du Gardien) */
Hooks.on("updateSetting", (setting) => {
  if (setting.key !== `${ID}.state`) return;
  const s = getState();
  if (s.speaker !== voice.cur) { voice.cur = s.speaker; voice.lastSwitch = Date.now(); }
  if (s.speaker && !isPlayerParticipant(s.speaker, s)) voice.lastNpc = s.speaker;
  if (!s.active) { voice.prev = null; voice.lastNpc = null; }
});

/* ================================================================== */
/*  Scène : les portraits chez tout le monde                           */
/* ================================================================== */

const Stage = {
  el: null,

  render() {
    if (!game.ready) return;
    const state = getState();
    const isGM = game.user.isGM;
    const list = state.participants.filter((p) => isGM || !p.hidden);

    if (!state.active || !list.length) return this.remove();

    const era = eraOf(state);
    const pos = game.settings.get(ID, "position");
    const size = game.settings.get(ID, "size");
    const collapsed = game.settings.get(ID, "collapsed");

    if (!this.el) {
      this.el = document.createElement("section");
      this.el.id = "cnv-stage";
      this.el.addEventListener("click", (ev) => this.onClick(ev));
      this.el.addEventListener("pointerdown", (ev) => { if (ev.target.closest(".cnv-head")) this.startDrag(ev); });
      document.body.append(this.el);
      requestAnimationFrame(() => this.el?.classList.add("cnv-in"));
    }
    const prevSpeaker = this.el.dataset.speaker ?? "";
    this.el.className = `cnv-stage cnv-era-${era} cnv-pos-${pos}${collapsed ? " cnv-collapsed" : ""}${isGM ? " cnv-gm" : ""} cnv-in`;
    this.el.style.setProperty("--cnv-size", `${size}px`);
    if (pos === "free") {
      const fp = game.settings.get(ID, "freePos") ?? {};
      this.el.style.left = `${Number.isFinite(fp.left) ? fp.left : Math.round(window.innerWidth / 2 - 200)}px`;
      this.el.style.top = `${Number.isFinite(fp.top) ? fp.top : 80}px`;
    } else {
      this.el.style.left = "";
      this.el.style.top = "";
    }
    this.el.dataset.speaker = state.speaker ?? "";

    const figs = list.map((p, i) => {
      const speaking = p.id === state.speaker;
      const name = p.unknown ? (isGM ? `${esc(p.name)} <i class="fa-solid fa-mask" title="Nom masqué aux joueurs"></i>` : "???") : esc(p.name);
      const key = isGM && i < MAX_KEYS ? `<span class="cnv-key" title="Maj + pavé numérique ${i + 1}">${i + 1}</span>` : "";
      const talking = voice.talking.has(p.id);
      return `<figure class="cnv-p${talking ? " cnv-talking" : ""}${speaking ? " cnv-speaking" : ""}${state.speaker && !speaking ? " cnv-listening" : ""}${p.hidden ? " cnv-hidden" : ""}${speaking && prevSpeaker !== p.id ? " cnv-new-speaker" : ""}"
        data-id="${p.id}" style="--i:${i}${talking ? `;--cnv-voice:${esc(voice.talking.get(p.id))}` : ""}" ${isGM ? `data-tooltip="Cliquer pour donner la parole"` : ""}>
        ${key}
        <div class="cnv-frame"><img src="${esc(p.img)}" alt="" draggable="false"><span class="cnv-voice" aria-hidden="true"><i></i><i></i><i></i></span></div>
        <figcaption><span class="cnv-name">${name}</span>${p.subtitle && !p.unknown ? `<span class="cnv-sub">${esc(p.subtitle)}</span>` : ""}</figcaption>
        ${p.hidden ? `<span class="cnv-hidden-tag" title="Invisible pour les joueurs"><i class="fa-solid fa-eye-slash"></i></span>` : ""}
      </figure>`;
    }).join("");

    this.el.innerHTML = `
      <header class="cnv-head">
        ${state.title ? `<span class="cnv-title">${esc(state.title)}</span>` : ""}
        <button type="button" class="cnv-btn" data-cnv="smaller" data-tooltip="Portraits plus petits"><i class="fa-solid fa-minus"></i></button>
        <button type="button" class="cnv-btn" data-cnv="bigger" data-tooltip="Portraits plus grands"><i class="fa-solid fa-plus"></i></button>
        <button type="button" class="cnv-btn${pos === "free" ? " cnv-on" : ""}" data-cnv="free" data-tooltip="${pos === "free" ? "Revenir en bande fixe" : "Mode libre : déplacer où vous voulez"}"><i class="fa-solid fa-up-down-left-right"></i></button>
        <button type="button" class="cnv-btn" data-cnv="collapse" data-tooltip="${collapsed ? "Afficher" : "Réduire"}"><i class="fa-solid ${collapsed ? "fa-chevron-down" : "fa-chevron-up"}"></i></button>
        ${isGM ? `<button type="button" class="cnv-btn" data-cnv="manage" data-tooltip="Fenêtre du Gardien"><i class="fa-solid fa-users-gear"></i></button>
        <button type="button" class="cnv-btn" data-cnv="stop" data-tooltip="Terminer la conversation"><i class="fa-solid fa-xmark"></i></button>` : ""}
      </header>
      <div class="cnv-row">${figs}</div>`;
    if (pos === "free") requestAnimationFrame(() => this.clamp());
  },

  /** Garde la fenêtre libre à l'écran (changement de taille de fenêtre, portraits plus grands…) */
  clamp() {
    const el = this.el;
    if (!el || !el.classList.contains("cnv-pos-free")) return;
    const r = el.getBoundingClientRect();
    const left = Math.min(Math.max(0, r.left), Math.max(0, window.innerWidth - r.width));
    const top = Math.min(Math.max(0, r.top), Math.max(0, window.innerHeight - 40));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  },

  /** Déplacement à la souris par le titre, en mode libre */
  startDrag(ev) {
    const el = this.el;
    if (!el || !el.classList.contains("cnv-pos-free") || ev.button !== 0) return;
    if (ev.target.closest("[data-cnv]")) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    const dx = ev.clientX - r.left;
    const dy = ev.clientY - r.top;
    el.classList.add("cnv-dragging");
    const move = (e) => {
      el.style.left = `${Math.round(Math.min(Math.max(0, e.clientX - dx), window.innerWidth - 60))}px`;
      el.style.top = `${Math.round(Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 30))}px`;
    };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      el.classList.remove("cnv-dragging");
      await game.settings.set(ID, "freePos", { left: parseInt(el.style.left), top: parseInt(el.style.top) });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  },

  remove() {
    if (!this.el) return;
    const el = this.el;
    this.el = null;
    el.classList.remove("cnv-in");
    el.classList.add("cnv-out");
    setTimeout(() => el.remove(), 450);
  },

  async onClick(ev) {
    const btn = ev.target.closest("[data-cnv]");
    if (btn) {
      const a = btn.dataset.cnv;
      if (a === "collapse") { await game.settings.set(ID, "collapsed", !game.settings.get(ID, "collapsed")); return this.render(); }
      if (a === "smaller" || a === "bigger") {
        const cur = game.settings.get(ID, "size");
        const next = Math.min(200, Math.max(70, cur + (a === "bigger" ? 10 : -10)));
        if (next !== cur) await game.settings.set(ID, "size", next);
        return;
      }
      if (a === "free") {
        const pos = game.settings.get(ID, "position");
        if (pos !== "free") {
          // on part de l'endroit où se trouve la bande
          const r = this.el.getBoundingClientRect();
          await game.settings.set(ID, "freePos", { left: Math.round(r.left), top: Math.round(r.top) });
        }
        await game.settings.set(ID, "position", pos === "free" ? "top" : "free");
        return;
      }
      if (a === "manage") return ManagerApp.toggle();
      if (a === "stop") return stop();
      return;
    }
    if (!game.user.isGM) return;
    const fig = ev.target.closest("figure.cnv-p");
    if (fig) setSpeaker(fig.dataset.id);
  }
};

/* ================================================================== */
/*  Fenêtre du Gardien                                                 */
/* ================================================================== */

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

/** Les investigateurs de l'époque (personnages des joueurs) : réglage de la Bascule d'époque, sinon personnages appartenant à un joueur.
 *  Pour chacun : le joueur et s'il est connecté. */
function investigateurs(era) {
  const parUuid = new Map();
  const ajouter = (a, u) => { if (!a || a.type === "npc") return; const x = parUuid.get(a.uuid) ?? { actor: a, joueurs: [] }; if (u && !x.joueurs.includes(u)) x.joueurs.push(u); parUuid.set(a.uuid, x); };
  const joueurs = game.users.filter((u) => !u.isGM);
  if (active("coc7-bascule-epoque")) {
    try { const c = game.settings.get("coc7-bascule-epoque", "characters") ?? {}; for (const u of joueurs) ajouter(game.actors.get(c[u.id]?.[era]), u); } catch (err) { /* rien */ }
  }
  for (const a of game.actors) {
    if (a.type !== "character") continue;
    const e = a.flags?.["coc7-luck-tracker"]?.era;
    if (e && e !== era) continue;
    const proprio = joueurs.filter((u) => a.testUserPermission(u, "OWNER"));
    if (!proprio.length) continue;
    if (!e && parUuid.size && !proprio.some((u) => u.character?.id === a.id)) continue;
    for (const u of proprio) ajouter(a, u);
  }
  return [...parUuid.values()].sort((x, y) => x.actor.name.localeCompare(y.actor.name, "fr"));
}

class ManagerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static DEFAULT_OPTIONS = {
    id: "conversations-pnj-manager",
    tag: "div",
    classes: ["cnv-manager"],
    window: { title: "Conversation", icon: "fa-solid fa-comments", resizable: true },
    position: { width: 520, height: 640 },
    actions: {
      start: ManagerApp.#start,
      stop: ManagerApp.#stop,
      addSelected: ManagerApp.#addSelected,
      remove: ManagerApp.#remove,
      up: ManagerApp.#up,
      down: ManagerApp.#down,
      toggleHidden: ManagerApp.#toggleHidden,
      toggleUnknown: ManagerApp.#toggleUnknown,
      speak: ManagerApp.#speak,
      pickImage: ManagerApp.#pickImage,
      clear: ManagerApp.#clear,
      savePreset: ManagerApp.#savePreset,
      loadPreset: ManagerApp.#loadPreset,
      deletePreset: ManagerApp.#deletePreset,
      toggleInv: ManagerApp.#toggleInv,
      addPresents: ManagerApp.#addPresents
    }
  };

  static PARTS = { main: { template: `modules/${ID}/templates/manager.hbs`, scrollable: [".cnv-list"] } };

  static toggle() {
    if (!game.user.isGM) return;
    if (this.instance?.rendered) return this.instance.close();
    this.instance = new ManagerApp();
    this.instance.render({ force: true });
  }

  async _prepareContext() {
    const state = getState();
    const era = eraOf(state);
    return {
      state,
      eraLabel: era === "modern" ? "moderne" : "années 30",
      eras: [
        { id: "auto", label: "Automatique (époque de la Bascule)", selected: state.era === "auto" },
        { id: "1933", label: "Années 30 (Art Déco)", selected: state.era === "1933" },
        { id: "modern", label: "Moderne (écran polaire)", selected: state.era === "modern" }
      ],
      investigateurs: investigateurs(era).map(({ actor, joueurs }) => ({
        uuid: actor.uuid, name: actor.name, img: actor.img && !actor.img.includes("mystery-man") ? actor.img : (actor.prototypeToken?.texture?.src ?? actor.img),
        dans: state.participants.some((p) => p.actorUuid === actor.uuid),
        connecte: joueurs.some((u) => u.active),
        joueur: joueurs.map((u) => u.name).join(", ")
      })),
      participants: state.participants.map((p, i) => ({ ...p, index: i + 1, speaking: p.id === state.speaker, first: i === 0, last: i === state.participants.length - 1 })),
      presets: game.settings.get(ID, "presets") ?? [],
      hasPresets: (game.settings.get(ID, "presets") ?? []).length > 0
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element;

    // Dépôt d'acteurs / jetons depuis la barre latérale ou le canevas
    const zone = root.querySelector(".cnv-drop");
    zone?.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("cnv-over"); });
    zone?.addEventListener("dragleave", () => zone.classList.remove("cnv-over"));
    zone?.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      zone.classList.remove("cnv-over");
      try {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev);
        const docs = [];
        if (data?.type === "Actor" || data?.type === "Token") docs.push(await fromUuid(data.uuid));
        else if (data?.type === "Folder") {
          const folder = await fromUuid(data.uuid);
          if (folder?.type === "Actor") docs.push(...folder.contents);
        }
        const n = await addActors(docs.filter(Boolean));
        if (!n) ui.notifications.info("Rien de nouveau à ajouter (acteur déjà présent ou type non pris en charge).");
      } catch (err) {
        console.error(`${ID} | dépôt`, err);
        ui.notifications.error("Conversation : impossible d'ajouter cet élément.");
      }
    });

    // Champs texte : enregistrés en quittant le champ
    root.querySelectorAll("[data-field]").forEach((input) => {
      input.addEventListener("change", async () => {
        const state = getState();
        const field = input.dataset.field;
        if (field === "title") return setState({ title: input.value.trim() });
        if (field === "era") return setState({ era: input.value });
        const p = state.participants.find((x) => x.id === input.closest("[data-id]")?.dataset.id);
        if (!p) return;
        p[field] = input.value.trim();
        await setState({ participants: state.participants });
      });
    });
  }

  /* ---- actions ---- */
  static #start() { return start(); }
  static #stop() { return stop(); }

  static async #addSelected() {
    const tokens = canvas.tokens?.controlled ?? [];
    if (!tokens.length) return ui.notifications.warn("Sélectionnez d'abord des jetons sur la scène.");
    const n = await addActors(tokens);
    ui.notifications.info(`${n} participant(s) ajouté(s).`);
  }

  static async #edit(target, fn) {
    const state = getState();
    const id = target.closest("[data-id]")?.dataset.id;
    const i = state.participants.findIndex((p) => p.id === id);
    if (i < 0) return;
    const patch = fn(state, i) ?? {};
    await setState({ participants: state.participants, ...patch });
  }

  /** Clic sur un investigateur : il entre dans la conversation, ou en sort. */
  static async #toggleInv(ev, t) {
    const uuid = t.dataset.uuid; const state = getState();
    const i = state.participants.findIndex((p) => p.actorUuid === uuid);
    if (i >= 0) { const [p] = state.participants.splice(i, 1); await setState({ participants: state.participants, ...(state.speaker === p.id ? { speaker: null } : {}) }); return; }
    const a = await fromUuid(uuid); if (a) await addActors([a]);
  }
  /** Tous les investigateurs des joueurs connectés. */
  static async #addPresents() {
    const era = eraOf(getState());
    const liste = investigateurs(era).filter((x) => x.joueurs.some((u) => u.active)).map((x) => x.actor);
    if (!liste.length) return ui.notifications.info("Conversation : aucun joueur connecté n'a d'investigateur pour cette époque.");
    const n = await addActors(liste);
    if (!n) ui.notifications.info("Conversation : les investigateurs présents sont déjà dans la conversation.");
  }

  static #remove(ev, t) {
    return ManagerApp.#edit(t, (s, i) => {
      const [p] = s.participants.splice(i, 1);
      return s.speaker === p.id ? { speaker: null } : {};
    });
  }
  static #up(ev, t) { return ManagerApp.#edit(t, (s, i) => { if (i > 0) [s.participants[i - 1], s.participants[i]] = [s.participants[i], s.participants[i - 1]]; }); }
  static #down(ev, t) { return ManagerApp.#edit(t, (s, i) => { if (i < s.participants.length - 1) [s.participants[i + 1], s.participants[i]] = [s.participants[i], s.participants[i + 1]]; }); }
  static #toggleHidden(ev, t) { return ManagerApp.#edit(t, (s, i) => { s.participants[i].hidden = !s.participants[i].hidden; }); }
  static #toggleUnknown(ev, t) { return ManagerApp.#edit(t, (s, i) => { s.participants[i].unknown = !s.participants[i].unknown; }); }
  static #speak(ev, t) { return setSpeaker(t.closest("[data-id]")?.dataset.id); }

  static async #pickImage(ev, t) {
    const id = t.closest("[data-id]")?.dataset.id;
    const current = getState().participants.find((p) => p.id === id)?.img;
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({
      type: "image",
      current,
      callback: async (path) => {
        const state = getState();
        const p = state.participants.find((x) => x.id === id);
        if (!p) return;
        p.img = path;
        await setState({ participants: state.participants });
      }
    }).render(true);
  }

  static async #clear() {
    const ok = await DialogV2.confirm({
      window: { title: "Vider la conversation" },
      content: "<p>Retirer tous les participants ?</p>",
      rejectClose: false
    });
    if (ok) await setState({ participants: [], speaker: null, active: false });
  }

  static async #savePreset() {
    const state = getState();
    if (!state.participants.length) return ui.notifications.warn("La conversation est vide.");
    const name = await DialogV2.prompt({
      window: { title: "Enregistrer la conversation" },
      content: `<div class="form-group"><label>Nom</label><div class="form-fields"><input type="text" name="name" value="${esc(state.title || "Conversation")}" autofocus></div></div>`,
      ok: { label: "Enregistrer", callback: (e, b) => b.form.elements.name.value.trim() },
      rejectClose: false
    });
    if (!name) return;
    const presets = (game.settings.get(ID, "presets") ?? []).filter((p) => p.name !== name);
    presets.push({ id: uid(), name, title: state.title, era: state.era, participants: clone(state.participants) });
    presets.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    await game.settings.set(ID, "presets", presets);
    ui.notifications.info(`Conversation « ${name} » enregistrée.`);
  }

  static async #loadPreset(ev, t) {
    const sel = t.closest(".cnv-presets")?.querySelector("select");
    const preset = (game.settings.get(ID, "presets") ?? []).find((p) => p.id === sel?.value);
    if (!preset) return;
    await setState({
      title: preset.title ?? "",
      era: preset.era ?? "auto",
      speaker: null,
      participants: clone(preset.participants).map((p) => ({ ...p, id: uid() }))
    });
    ui.notifications.info(`Conversation « ${preset.name} » chargée.`);
  }

  static async #deletePreset(ev, t) {
    const sel = t.closest(".cnv-presets")?.querySelector("select");
    const presets = game.settings.get(ID, "presets") ?? [];
    const preset = presets.find((p) => p.id === sel?.value);
    if (!preset) return;
    const ok = await DialogV2.confirm({ window: { title: "Supprimer" }, content: `<p>Supprimer « ${esc(preset.name)} » ?</p>`, rejectClose: false });
    if (ok) await game.settings.set(ID, "presets", presets.filter((p) => p.id !== preset.id));
  }
}

/* ================================================================== */
/*  Bouton dans la barre de gauche                                     */
/* ================================================================== */

Hooks.on("getSceneControlButtons", (controls) => {
  const tokens = controls.tokens;
  if (!tokens?.tools) return;
  tokens.tools.conversationsPnj = {
    name: "conversationsPnj",
    title: "Conversation (portraits des PNJ)",
    icon: "fa-solid fa-comments",
    order: Object.keys(tokens.tools).length,
    button: true,
    visible: game.user.isGM,
    onChange: () => ManagerApp.toggle()
  };
});

/* La Bascule d'époque change le thème : on redessine */
Hooks.on("updateSetting", (setting) => {
  if (setting.key === "coc7-bascule-epoque.currentEra") Stage.render();
});
