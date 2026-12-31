'use strict';
/* Ozbak Lifelist — Supabase-backed app.
   Reads are LIVE from the owner's Supabase project (public anon key,
   client-safe by design). Writes go through the signed-in admin user's
   JWT (Supabase Auth + user_roles RLS). Offline: last-good dataset is
   cached in localStorage, pending-confirmation catches stay local-only,
   and confirmed writes queue in a persisted outbox until sync can run. */

const SB_URL = 'https://dapfearinbupdsuglrcs.supabase.co';
const SB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhcGZlYXJpbmJ1cGRzdWdscmNzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTc2NDMyOTYsImV4cCI6MjA3MzIxOTI5Nn0.XNSEw0GX7BuC-rBDoY-ow-NJ-Ed_-8cEDnI3W8_nAh0';
const LS_KEY = 'ozbakAppV2';
const SESSION_KEY = 'ozbakSession';
const LANG_KEY = 'ozbakLang';
const VIEW_KEY = 'ozbakViewMode';

let lang = localStorage.getItem(LANG_KEY) || 'en';
let viewMode = localStorage.getItem(VIEW_KEY) || 'grid';
let route = { name: 'home' };
let state = null;
let adminUnlocked = false; // true only when signed in AND verified as admin in Supabase (user_roles)
let formPhoto = null;        // dataURL chosen/cropped in the admin form
let tmpPhotoDataUrl = null;  // optional photo chosen in the Tmp form
const APP_VERSION = 'r244'
const DATA_DATE = '2026-12-19';   // shown in Admin summary; bump with data.json on each deploy
let transferFromId = null;   // missing_qc fish id being transferred
let editId = null;           // fish id being edited
let pendingEditId = null;    // fish to load when Admin opens (popup Edit button)

/* ---------------- i18n ---------------- */
const T = {
  en: {
    nav_home: 'Home', nav_main: 'Main species', nav_sub: 'Subspecies and variants', nav_hyb: 'Hybrids',
    nav_missing: 'Missing', nav_missing_fw: 'Missing Freshwater', nav_missing_sw: 'Missing Saltwater', fw_label: 'Freshwater', sw_label: 'Saltwater', nav_admin: 'Admin',
    footer_text: 'Ozbak — Lifelist · Catch & release',
    hero_title: 'Ozbak — Lifelist',
    hero_intro: "I'm Ozbak, a lifelister from Montréal (Anjou), Québec. I fish from shore, almost always catch & release, and I keep track of every species I catch.",
    what_title: 'What is a lifelist?',
    what_text: 'A lifelist is the search for ALL fish species — micro or monster, every size counts — as long as it is caught on a line. Each new species, once its identification is confirmed, takes the next number on the list, in catch order.',
    follow: 'Follow me',
    qr_caption: 'Scan to see my lifelist', regions_title: 'Regions fished', regions_hint: 'Tap to enlarge',
    galleries: 'Galleries', latest_title: 'Latest catches',
    prio_title_qc: '★ Québec priorities', prio_title_voy: '★ Travel priorities', prio_title_sw: '★ Saltwater priorities', prio_add: '☆ Make priority', prio_remove: '★ Remove from priorities', prio_sw_add: '☆ Saltwater priority', prio_sw_remove: '★ Remove Saltwater priority',
    prio_full: 'You already have 5 priority quests — remove one first.',
    stats: 'Statistics',
    stat_year: 'By year', stat_place: 'By country / region', stat_water: 'Freshwater vs Saltwater', stat_family: 'By family',
    stat_curve: 'Cumulative progress', stats_open: 'View statistics',
    stat_goal_lifelist: 'Lifelist — main species', stat_goal_qc: 'Québec — freshwater fish',
    stat_records: 'Records',
    rec_best_day: 'Biggest day', rec_best_month: 'Best month', rec_streak: 'Years in a row', rec_outings: 'Fishing outings',
    stats_short: 'Statistics',
    tr_title: 'Trophies',
    tr_trophies_word: 'trophies', tr_unlocked_word: 'unlocked', tr_sort_default: 'Default order', tr_sort_unlocked: 'Unlocked first', tr_sort_locked: 'Locked first',
    tr_unlocked: 'Unlocked', tr_locked: 'Locked',
    tr_jalons: 'Milestones', tr_firsts: 'Firsts', tr_collections: 'Collections', tr_quebec: 'Québec', tr_dest: 'Destinations', tr_external: 'Trophées externes', tr_minimum: 'Minimum', tr_external: 'External trophies', tr_minimum: 'Minimum',
    goals_title: 'Goals', goal_life_target: 'Lifelist goal',
    goal_qc_target: 'Québec goal', goals_note: 'Both counts are automatic: the lifelist count is your main species caught, and the Québec count is the goal minus your remaining Missing QC quests.',
    goals_saved: 'Goals saved — they will apply on all your devices.', save_btn: 'Save',
    search_ph: 'Search a species…',
    all_families: 'All families', all_types: 'All types', all_codes: 'All codes', all_zones: 'All zones', zone_label: 'Zone', all_countries: 'All countries', all_places: 'All regions', all_years: 'All years',
    f_local: 'Local name (optional)', local_name: 'Local name',
    f_endemic: '★ Endemic species', endemic: 'Endemic', endemic_only: '★ Endemics only', unique_only: '◆ Uniques only', unique_region: 'Unique to the region',
    code_legend: 'Qc = Québec species (can be caught elsewhere) · Rt = road trip · V = travel · Tmp = temporary, information to validate · ★ = endemic',
    code_legend_sw: 'SWa = St. Lawrence · SWb = New England / Gulf of Maine · SWc = Mid-Atlantic · SWd = Southeastern United States · Qc/Rt = freshwater species also present in saltwater · ★ = endemic',
    sw_regions_label: 'Saltwater regions', sw_regions_save: 'Save saltwater regions',
    tmp_to_validate: 'Information to validate', miss_tmp: 'Temporary', miss_v: 'Travel', edit_btn: 'Edit', local_save: 'Save local name', tmp_convert: 'Convert',
    adm_todo: 'To handle', adm_fish: 'Fish', adm_tmp: 'Temporary Missing', adm_data: 'Data', adm_settings: 'Settings', adm_security: 'Security', adm_trash: 'Trash', trash_text: 'Deleted in the last 30 days. Restorable in one tap; after 30 days, erased for good automatically.', trash_empty: 'Trash is empty.', trash_restore: 'Restore', trash_erase: 'Erase', trash_left: 'days left', adm_show: 'Show', adm_hide: 'Hide',
    adm_backup: 'Backup', adm_visits: 'Visits', adm_todo_count: 'To handle',
    tmp_title: 'Add a temporary Missing', tmp_text: 'Note what a local told you, on the spot. The fiche is public with a Tmp code and an “information to validate” note, outside the Qc/Rt counters, until the information is checked and converted to a real Qc / Rt / V code.',
    tmp_region: 'Region (existing or new, e.g. Cuba)', tmp_notes: 'Notes — what the local said, where…', tmp_add: 'Add the Tmp fiche', tmp_saved: 'Tmp fiche added: ', tmp_required: 'Give at least one name (English, French or scientific).', tmp_list: 'Temporary fiches to validate', tmp_empty: 'No temporary fiche.', edit_search_ph: 'Search by name, scientific name or #…', tmp_photo: 'Photo (optional)',
    endemic_hint: 'Very restricted range (a single place). Ticks itself when the species is one of your known endemics.',
    bk_never: 'No backup yet on this device', bk_today: 'Last backup: today', bk_days: 'Last backup: {d} day(s) ago', bk_due: 'Backup recommended',
    sort_number: 'Sort: number', sort_name: 'Sort: name', sort_family: 'Sort: family',
    dir_desc: '↓ Descending', dir_asc: '↑ Ascending', priority: '★ Priority',
    species: 'species', no_results: 'No species matches your search.', reset_filters: 'Reset filters',
    grid: 'Grid', list: 'List',
    identification: 'Identification', scientific: 'Scientific name', english: 'English name',
    french: 'French name', family: 'Family', water_type: 'Water type', capture: 'Capture',
    date: 'Date', country: 'Country', place: 'Region', notes: 'Notes', share: 'Share', card_btn: 'Card', card_title: 'Your Instagram card', download: 'Download',
    inat: 'See the identification on iNaturalist (other photos)',
    quest: 'Quest', suggested_place: 'Suggested place', when: 'When',
    gal_main_d: 'My main collection of caught fish species.',
    gal_sub_d: 'Subspecies and variants I have caught.',
    gal_hyb_d: 'Hybrids I have caught.',
    gal_missing_d: 'Freshwater fish I have not caught yet — in Québec and on road trips.',
    gal_missing_sw_d: 'Saltwater fish I have not caught yet — from the St. Lawrence to Florida.',
    miss_qc: 'Québec', miss_rt: 'Road trip', all_regions: 'All regions', regions: 'Regions',
    transfer: 'Transfer (I caught it!)',
    admin_title: 'Admin',
    login_title: 'Admin login',
    login_text: 'Sign in with the app owner’s Supabase account. Only an admin account can add or edit fish — visitors only ever read the public site. The data control lives inside the admin panel only, so nobody you show the app to can turn it on.',
    email: 'Email', password: 'Password', sign_in: 'Sign in', sign_out: 'Sign out', signed_in_as: 'Signed in as',
    login_failed: 'Sign-in failed — check the email and password.',
    not_admin: 'This account is not an admin account for this app.',
    sync_status: 'Sync status', synchronized: 'Synchronized', pending_sync: 'Pending', sync_offline: 'Offline',
    data_control: 'Data control (sync)', sync_blocked: 'Sync blocked', sync_wifi: 'Wi-Fi only', sync_both: 'Wi-Fi + mobile data',
    sync_now: 'Sync now', backup_btn: '⬇ Full backup (ZIP: data + photos)', backup_running: 'Preparing backup…',
    offline_title: 'Offline cache', offline_text: 'Tick your lifelist, the freshwater regions and/or the saltwater zones (SWa–SWd) on your route, then one download prepares everything. Species shared by several regions or zones are downloaded only once.', offline_lifelist: 'My lifelist (3 galleries)',
    offline_prepare: 'Prepare the selection', offline_remove: 'Remove the selection', offline_none: 'No region prepared on this device yet.',
    offline_ready: 'Ready', offline_downloading: 'Downloading… {done}/{total} images', offline_done: 'Done: {n} images ready ({mb} MB) for {regions}.',
    offline_removed: 'Removed from this device: {regions}.', offline_select: 'Tick at least one box first.', offline_unsupported: 'Offline cache is not available in this browser.', offline_images: 'images',
    bio_lock_title: 'Admin locked', bio_lock_text: 'This device asks for your fingerprint before opening the Admin — so nobody else can touch your lifelist.',
    bio_unlock_btn: 'Unlock with fingerprint', bio_fallback: 'Fingerprint problem? Disable the lock with your password', bio_disable_pw: 'Disable the fingerprint lock',
    bio_failed: 'Fingerprint check failed — try again, or use the password option below.', bio_panel_title: 'Fingerprint lock (this device)',
    bio_on_text: 'ON — this device will ask for your fingerprint before opening the Admin. Your password still works as the fallback.', bio_turn_off: 'Turn off the fingerprint lock',
    bio_off_text: 'OFF — turn it on to require your fingerprint before anyone can open the Admin on this device. Your password account stays the real key.', bio_turn_on: 'Turn on the fingerprint lock',
    bio_unavailable: 'No fingerprint / face unlock available in this browser on this device.',
    sync_error: 'Sync problem: the last change could not be sent. It stays saved on this device and will be retried.',
    sync_done_msg: 'Sync done — the site copy is now up to date.',
    sync_queued_msg: 'Saved on this device — it will sync when sign-in, connection and the data control allow it.',
    add_title: 'Add a fish', edit_title: 'Edit a fish',
    f_gallery: 'Gallery', f_status: 'Add as', st_pending: 'Pending confirmation (shown as Unconfirmed)', st_caught: 'Confirmed (gets the next number)',
    f_en: 'English name', f_fr: 'French name', f_sci: 'Scientific name', f_family: 'Family',
    f_water: 'Water type', f_date: 'Capture date', f_country: 'Country', f_place: 'Region (province / state)',
    f_notes: 'Notes', f_inat: 'iNaturalist link (optional)', f_photo: 'Photo — pick from the device gallery',
    crop_hint: 'Crop: drag the photo, use the zoom slider, then Apply crop. The original on the phone is never touched.',
    apply_crop: 'Apply crop', skip_crop: 'Keep full photo', photo_ready: 'Photo ready ✓',
    save: 'Save', cancel_edit: 'Cancel edit', edit_existing: 'Edit an existing fish',
    choose_fish: 'Choose a fish…', f_num: 'Number (#) — change ONLY to fix a validation-order mistake: the fish is inserted there and higher numbers shift up by one',
    dup_title: 'Duplicate warning', dup_msg: 'This scientific name already exists in your list: ',
    dup_ask: 'Save anyway?', pending_title: 'Pending confirmation',
    pending_empty: 'Nothing pending. New catches you add as "pending" will wait here, unnumbered and marked "Unconfirmed" on the site, until you confirm the identification.',
    confirm_btn: 'Confirm (assign next #)', delete_btn: 'Delete',
    unconfirmed: 'Unconfirmed',
    unconfirmed_note: 'Identification awaiting confirmation — the number and species may still change.',
    saved_pending: 'Saved as pending — no number, shown as "Unconfirmed" on the site until confirmed.',
    saved_caught: 'Saved and published with #', transferred: 'Transferred! It left Missing.',
    updated: 'Fish updated.',
    family_required: 'Family is required — the species table refuses a fish without one.',
    confirm_queued: 'Confirmation already queued — it will go through once sync clears.',
    op_removed: 'Queued operation removed.',
    del_btn: 'Delete this fish', del_intro: 'You are about to permanently delete:',
    del_consequence: 'It will be removed from the app and from the public site. The other fish keep their numbers. This cannot be undone.',
    del_type_label: 'Type the fish number to confirm', del_final: 'Delete permanently', del_cancel: 'Cancel',
    deleted_msg: 'Fish deleted.',
    data_source: 'Data source', source_live: 'Supabase — live data', source_cache: 'Saved copy on this device (the live data could not be reached)',
    source_bundled: 'Bundled copy in the app (the live data could not be reached)', refresh_btn: 'Reload data from Supabase',
    missing_admin_note: 'Admin is unlocked: you can transfer a missing species you caught from the Missing gallery.',
    home_admin_note: 'Admin: add a fish to my lifelist',
    required: 'English and scientific names are required (French name optional).',
    gb_title: 'Guestbook', gb_intro: 'Leave a message for Ozbak — it will be published once he approves it.',
    gb_name: 'Your name (optional)', gb_message: 'Your message', gb_contact: 'Your Instagram / Facebook (optional)',
    gb_send: 'Send', gb_sent: 'Thank you! Your message will be published once approved.',
    gb_empty: 'No message yet — be the first to sign!', gb_anon: 'Anonymous',
    adm_health: 'Data health', health_ok: 'All good — nothing to fix.', health_no_photo: 'Caught fish without photo', health_no_inat: 'Caught fish without iNaturalist link', health_no_date: 'Caught fish without date', health_no_family: 'Fish without family', health_no_drawing: 'Missing fiches without drawing', health_dup_sci: 'Duplicate scientific names', health_dup_num: 'Duplicate capture numbers', health_inat_check: 'Check iNaturalist links', health_inat_checking: 'Checking…', health_inat_ok: 'iNaturalist links: all good', health_inat_bad: 'iNaturalist links to check',
    gb_msg_required: 'Write a message first.', gb_error: 'Could not send the message — try again later.',
    gb_admin_title: 'Guestbook', gb_visits: 'Visits', gb_pending_title: 'Messages awaiting approval',
    gb_approve: 'Approve', gb_pending_empty: 'No message awaiting approval.', gb_approved_count: 'Published messages'
  },
  fr: {
    nav_home: 'Accueil', nav_main: 'Espèces principales', nav_sub: 'Sous-espèces et variants', nav_hyb: 'Hybrides',
    nav_missing: 'Manquants', nav_missing_fw: 'Manquants eau douce', nav_missing_sw: 'Manquants eau salée', fw_label: 'Eau douce', sw_label: 'Eau salée', nav_admin: 'Admin',
    footer_text: 'Ozbak — Lifelist · Remise à l’eau',
    hero_title: 'Ozbak — Lifelist',
    hero_intro: "Je suis Ozbak, un lifelister de Montréal (Anjou), au Québec. Je pêche du bord, presque toujours en remise à l'eau, et je note chaque espèce que je capture.",
    what_title: "C'est quoi, une lifelist ?",
    what_text: "Une lifelist, c'est la recherche de TOUS les poissons — micro ou monstre, toutes les tailles comptent — à condition de le prendre à la ligne. Chaque nouvelle espèce, une fois son identification confirmée, prend le prochain numéro de la liste, dans l'ordre de capture.",
    follow: 'Suivez-moi',
    qr_caption: 'Scanne pour voir ma lifelist', regions_title: 'Mes régions visitées', regions_hint: 'Clique pour agrandir',
    galleries: 'Galeries', latest_title: 'Dernières prises',
    prio_title_qc: '★ Priorités Québec', prio_title_voy: '★ Priorités Voyages', prio_title_sw: '★ Priorités Saltwater', prio_add: '☆ Mettre en prioritaire', prio_remove: '★ Retirer des prioritaires', prio_sw_add: '☆ Priorité Saltwater', prio_sw_remove: '★ Retirer priorité Saltwater',
    prio_full: 'Tu as déjà 5 quêtes prioritaires — retire-en une d\'abord.',
    stats: 'Statistiques',
    stat_year: 'Par année', stat_place: 'Par pays / région', stat_water: 'Eau douce vs eau salée', stat_family: 'Par famille',
    stat_curve: 'Progression cumulée', stats_open: 'Voir les statistiques',
    stat_goal_lifelist: 'Lifelist — espèces principales', stat_goal_qc: 'Québec — poissons d\'eau douce',
    stat_records: 'Records',
    rec_best_day: 'Plus grosse sortie', rec_best_month: 'Meilleur mois', rec_streak: 'Années de suite', rec_outings: 'Sorties de pêche',
    stats_short: 'Statistiques',
    tr_title: 'Trophées',
    tr_trophies_word: 'trophées', tr_unlocked_word: 'débloqués', tr_sort_default: 'Ordre actuel', tr_sort_unlocked: 'Débloqués d’abord', tr_sort_locked: 'Verrouillés d’abord',
    tr_unlocked: 'Débloqué', tr_locked: 'Verrouillé',
    tr_jalons: 'Jalons', tr_firsts: 'Premières fois', tr_collections: 'Collections', tr_quebec: 'Québec', tr_dest: 'Destinations',
    goals_title: 'Objectifs', goal_life_target: 'Objectif lifelist',
    goal_qc_target: 'Objectif Québec', goals_note: 'Les deux nombres sont automatiques : celui de la lifelist, ce sont tes espèces principales prises ; celui du Québec, c\'est l\'objectif moins tes quêtes Missing QC restantes.',
    goals_saved: 'Objectifs enregistrés — ils s\'appliqueront sur tous tes appareils.', save_btn: 'Enregistrer',
    search_ph: 'Rechercher une espèce…',
    all_families: 'Toutes les familles', all_types: 'Tous types', all_codes: 'Tous les codes', all_zones: 'Toutes les zones', zone_label: 'Zone', all_countries: 'Tous les pays', all_places: 'Toutes les régions', all_years: 'Toutes les années',
    f_local: 'Nom local (optionnel)', local_name: 'Nom local',
    f_endemic: '★ Espèce endémique', endemic: 'Endémique', endemic_only: '★ Endémiques seulement', unique_only: '◆ Uniques seulement', unique_region: 'Unique à la région',
    code_legend: 'Qc = espèce du Québec (peut être prise ailleurs) · Rt = road trip · V = voyage · Tmp = temporaire, information à valider · ★ = endémique',
    code_legend_sw: 'SWa = Saint-Laurent · SWb = Nouvelle-Angleterre / golfe du Maine · SWc = Médio-Atlantique · SWd = Sud-Est des États-Unis · Qc/Rt = espèces d’eau douce aussi présentes en eau salée · ★ = endémique',
    sw_regions_label: 'Régions eau salée', sw_regions_save: 'Enregistrer les régions eau salée',
    tmp_to_validate: 'Information à valider', miss_tmp: 'Temporaire', miss_v: 'Voyage', edit_btn: 'Modifier', local_save: 'Enregistrer le nom local', tmp_convert: 'Convertir',
    adm_health: 'Santé des données', health_ok: 'Tout est beau — rien à corriger.', health_no_photo: 'Prises sans photo', health_no_inat: 'Prises sans lien iNaturalist', health_no_date: 'Prises sans date', health_no_family: 'Poissons sans famille', health_no_drawing: 'Fiches Manquants sans dessin', health_dup_sci: 'Noms scientifiques en double', health_dup_num: 'Numéros de capture en double', health_inat_check: 'Vérifier les liens iNaturalist', health_inat_checking: 'Vérification…', health_inat_ok: 'Liens iNaturalist : tout est beau', health_inat_bad: 'Liens iNaturalist à vérifier',
    adm_todo: 'À traiter', adm_fish: 'Poisson', adm_tmp: 'Missing temporaire', adm_data: 'Données', adm_settings: 'Réglages', adm_security: 'Sécurité', adm_trash: 'Corbeille', trash_text: 'Supprimés depuis moins de 30 jours. Restaurables en un tap ; après 30 jours, effacés pour de vrai automatiquement.', trash_empty: 'La corbeille est vide.', trash_restore: 'Restaurer', trash_erase: 'Effacer', trash_left: 'jours restants', adm_show: 'Show', adm_hide: 'Hide',
    adm_backup: 'Sauvegarde', adm_visits: 'Visites', adm_todo_count: 'À traiter',
    tmp_title: 'Ajouter un Missing temporaire', tmp_text: 'Note sur place ce qu’un local t’a dit. La fiche est publique avec un code Tmp et la mention « information à valider », hors compteurs Qc/Rt, jusqu’à vérification puis conversion en vrai code Qc / Rt / V.',
    tmp_region: 'Région (existante ou nouvelle, ex. Cuba)', tmp_notes: 'Notes — ce que le local a dit, où…', tmp_add: 'Ajouter la fiche Tmp', tmp_saved: 'Fiche Tmp ajoutée : ', tmp_required: 'Donne au moins un nom (anglais, français ou scientifique).', tmp_list: 'Fiches temporaires à valider', tmp_empty: 'Aucune fiche temporaire.', edit_search_ph: 'Rechercher par nom, nom scientifique ou #…', tmp_photo: 'Photo (facultative)',
    endemic_hint: 'Aire de répartition très restreinte (un seul endroit). Se coche toute seule si l’espèce fait partie de tes endémiques connus.',
    bk_never: 'Aucune sauvegarde sur cet appareil', bk_today: "Dernière sauvegarde : aujourd'hui", bk_days: 'Dernière sauvegarde : il y a {d} jour(s)', bk_due: 'Sauvegarde recommandée',
    sort_number: 'Tri : numéro', sort_name: 'Tri : nom', sort_family: 'Tri : famille',
    dir_desc: '↓ Décroissant', dir_asc: '↑ Croissant', priority: '★ Prioritaire',
    species: 'espèces', no_results: 'Aucune espèce ne correspond à votre recherche.', reset_filters: 'Réinitialiser les filtres',
    grid: 'Grille', list: 'Liste',
    identification: 'Identification', scientific: 'Nom scientifique', english: 'Nom anglais',
    french: 'Nom français', family: 'Famille', water_type: "Type d'eau", capture: 'Capture',
    date: 'Date', country: 'Pays', place: 'Région', notes: 'Notes', share: 'Partager', card_btn: 'Carte', card_title: 'Ta carte Instagram', download: 'Télécharger',
    inat: "Voir l'identification sur iNaturalist (autres photos)",
    quest: 'Quête', suggested_place: 'Lieu suggéré', when: 'Quand',
    gal_main_d: 'Ma collection principale d’espèces de poissons capturées.',
    gal_sub_d: 'Sous-espèces et variants que j’ai capturés.',
    gal_hyb_d: 'Hybrides que j’ai capturés.',
    gal_missing_d: 'Les poissons d’eau douce que je n’ai pas encore capturés — au Québec et en road trip.',
    gal_missing_sw_d: 'Les poissons d’eau salée que je n’ai pas encore capturés — du Saint-Laurent à la Floride.',
    miss_qc: 'Québec', miss_rt: 'Road trip', all_regions: 'Toutes les régions', regions: 'Régions',
    transfer: 'Transférer (je l’ai pris !)',
    admin_title: 'Admin',
    login_title: 'Connexion admin',
    login_text: "Connecte-toi avec le compte Supabase du propriétaire de l'app. Seul un compte admin peut ajouter ou modifier des poissons — les visiteurs ne font que consulter le site public. Le contrôle des données se trouve seulement dans le panneau admin, pour que personne à qui tu montres l'app puisse l'activer.",
    email: 'Courriel', password: 'Mot de passe', sign_in: 'Se connecter', sign_out: 'Se déconnecter', signed_in_as: 'Connecté :',
    login_failed: 'Échec de connexion — vérifie le courriel et le mot de passe.',
    not_admin: "Ce compte n'est pas un compte admin pour cette app.",
    sync_status: 'État de la synchro', synchronized: 'Synchronisé', pending_sync: 'En attente', sync_offline: 'Hors ligne',
    data_control: 'Contrôle des données (synchro)', sync_blocked: 'Synchro bloquée', sync_wifi: 'Wi-Fi seulement', sync_both: 'Wi-Fi + données mobiles',
    sync_now: 'Synchroniser', backup_btn: '⬇ Sauvegarde complète (ZIP : données + photos)', backup_running: 'Préparation de la sauvegarde…',
    offline_title: 'Cache hors ligne', offline_text: 'Coche ta lifelist, les régions d’eau douce et/ou les zones d’eau salée (SWa–SWd) sur ta route, puis un seul téléchargement prépare tout. Les espèces communes à plusieurs régions ou zones ne sont téléchargées qu’une fois.', offline_lifelist: 'Ma lifelist (3 galeries)',
    offline_prepare: 'Préparer la sélection', offline_remove: 'Retirer la sélection', offline_none: 'Aucune région préparée sur cet appareil pour l’instant.',
    offline_ready: 'Prêt', offline_downloading: 'Téléchargement… {done}/{total} images', offline_done: 'Terminé : {n} images prêtes ({mb} Mo) pour {regions}.',
    offline_removed: 'Retiré de cet appareil : {regions}.', offline_select: 'Coche au moins une case d’abord.', offline_unsupported: 'Le cache hors ligne n’est pas disponible dans ce navigateur.', offline_images: 'images',
    bio_lock_title: 'Admin verrouillé', bio_lock_text: "Cet appareil demande ton empreinte avant d'ouvrir l'Admin — personne d'autre ne peut toucher à ta lifelist.",
    bio_unlock_btn: "Déverrouiller avec l'empreinte", bio_fallback: "Problème d'empreinte ? Désactive le verrou avec ton mot de passe", bio_disable_pw: "Désactiver le verrou par empreinte",
    bio_failed: "Vérification d'empreinte échouée — réessaie, ou utilise l'option mot de passe ci-dessous.", bio_panel_title: 'Verrou par empreinte (cet appareil)',
    bio_on_text: "ACTIVÉ — cet appareil demandera ton empreinte avant d'ouvrir l'Admin. Ton mot de passe reste la solution de secours.", bio_turn_off: "Désactiver le verrou par empreinte",
    bio_off_text: "DÉSACTIVÉ — active-le pour exiger ton empreinte avant qu'on puisse ouvrir l'Admin sur cet appareil. Ton compte par mot de passe reste la vraie clé.", bio_turn_on: "Activer le verrou par empreinte",
    bio_unavailable: "Aucun déverrouillage par empreinte / visage disponible dans ce navigateur sur cet appareil.",
    sync_error: "Problème de synchro : le dernier changement n'a pas pu être envoyé. Il reste enregistré sur cet appareil et sera réessayé.",
    sync_done_msg: 'Synchro terminée — la copie du site est maintenant à jour.',
    sync_queued_msg: "Enregistré sur cet appareil — la synchro se fera quand la connexion, le compte admin et le contrôle des données le permettront.",
    add_title: 'Ajouter un poisson', edit_title: 'Modifier un poisson',
    f_gallery: 'Galerie', f_status: 'Ajouter comme', st_pending: 'En attente de confirmation (affiché Non confirmé)', st_caught: 'Confirmé (reçoit le prochain numéro)',
    f_en: 'Nom anglais', f_fr: 'Nom français', f_sci: 'Nom scientifique', f_family: 'Famille',
    f_water: "Type d'eau", f_date: 'Date de capture', f_country: 'Pays', f_place: 'Région (province / État)',
    f_notes: 'Notes', f_inat: 'Lien iNaturalist (optionnel)', f_photo: 'Photo — choisir dans la galerie du téléphone',
    crop_hint: "Recadrage : déplace la photo, utilise le zoom, puis Appliquer. L'original du téléphone n'est jamais touché.",
    apply_crop: 'Appliquer le recadrage', skip_crop: 'Garder la photo entière', photo_ready: 'Photo prête ✓',
    save: 'Enregistrer', cancel_edit: 'Annuler la modification', edit_existing: 'Modifier un poisson existant',
    choose_fish: 'Choisir un poisson…', f_num: "Numéro (#) — à changer SEULEMENT pour corriger une erreur d'ordre de validation : le poisson s'insère là et les numéros plus élevés montent d'une coche",
    dup_title: 'Alerte doublon', dup_msg: 'Ce nom scientifique existe déjà dans ta liste : ',
    dup_ask: 'Enregistrer quand même ?', pending_title: 'En attente de confirmation',
    pending_empty: "Rien en attente. Les nouvelles prises ajoutées « en attente » resteront ici, sans numéro et marquées « Non confirmé » sur le site, jusqu'à confirmation de l'identification.",
    confirm_btn: 'Confirmer (donner le prochain #)', delete_btn: 'Supprimer',
    unconfirmed: 'Non confirmé',
    unconfirmed_note: 'Identification en attente de confirmation — le numéro et l’espèce peuvent encore changer.',
    saved_pending: "Enregistré en attente — pas de numéro, affiché « Non confirmé » sur le site jusqu'à confirmation.",
    saved_caught: 'Enregistré et publié avec le #', transferred: 'Transféré ! Il a quitté les Manquants.',
    updated: 'Poisson mis à jour.',
    family_required: 'La famille est obligatoire — la table des prises refuse un poisson sans famille.',
    confirm_queued: 'Confirmation déjà en attente — elle partira quand la synchro se débloque.',
    op_removed: 'Opération en attente retirée.',
    del_btn: 'Effacer ce poisson', del_intro: 'Tu es sur le point d’effacer définitivement :',
    del_consequence: "Il sera retiré de l'app et du site public. Les autres poissons gardent leurs numéros. C'est impossible à annuler.",
    del_type_label: 'Tape le numéro du poisson pour confirmer', del_final: 'Effacer définitivement', del_cancel: 'Annuler',
    deleted_msg: 'Poisson effacé.',
    data_source: 'Source des données', source_live: 'Supabase — données en direct', source_cache: "Copie enregistrée sur cet appareil (données en direct injoignables)",
    source_bundled: "Copie intégrée à l'app (données en direct injoignables)", refresh_btn: 'Recharger les données depuis Supabase',
    missing_admin_note: 'Admin déverrouillé : tu peux transférer une espèce manquante que tu as prise depuis la galerie Manquants.',
    home_admin_note: 'Admin : ajouter un poisson à ma lifelist',
    required: 'Les noms anglais et scientifique sont obligatoires (nom français optionnel).',
    gb_title: "Livre d'or", gb_intro: "Laisse un message pour Ozbak — il sera publié après son approbation.",
    gb_name: 'Ton nom (facultatif)', gb_message: 'Ton message', gb_contact: 'Ton Instagram / Facebook (facultatif)',
    gb_send: 'Envoyer', gb_sent: 'Merci ! Ton message sera publié après validation.',
    gb_empty: 'Aucun message pour l’instant — sois le premier à signer !', gb_anon: 'Anonyme',
    gb_msg_required: 'Écris un message d’abord.', gb_error: "Impossible d'envoyer le message — réessaie plus tard.",
    gb_admin_title: "Livre d'or", gb_visits: 'Visites', gb_pending_title: 'Messages en attente d’approbation',
    gb_approve: 'Approuver', gb_pending_empty: 'Aucun message en attente.', gb_approved_count: 'Messages publiés'
  }
};
const t = (k) => (T[lang] && T[lang][k]) || T.en[k] || k;

/* ---------------- helpers ---------------- */
const $ = (sel, el) => (el || document).querySelector(sel);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const isDataUrl = (s) => typeof s === 'string' && s.indexOf('data:') === 0;
function dataURLtoBlob(dataUrl) {
  const parts = String(dataUrl).split(',');
  const mime = ((parts[0] || '').match(/:(.*?);/) || [])[1] || 'image/jpeg';
  const bin = atob(parts[1] || '');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}
/* Legacy merged location, still read by the Lovable site: compose it from
   the separated country/place on every write, never drop it. */
function composeLocation(country, place) {
  const c = country === 'États-Unis' ? 'Usa' : (country || '');
  const p = place === 'Québec' ? 'Quebec' : (place || '');
  if (!c && !p) return '';
  return p ? c + ' (' + p + ')' : c;
}
/* Inverse of composeLocation — only a fallback for rows missing country/place. */
function parseLocation(loc) {
  const m = /^\s*(.*?)\s*\((.*)\)\s*$/.exec(loc || '');
  if (!m) return { country: '', place: '' };
  return { country: m[1] === 'Usa' ? 'États-Unis' : m[1], place: m[2] === 'Quebec' ? 'Québec' : m[2] };
}
const primaryName = (f) => (lang === 'fr' ? (f.name_fr || f.name_en) : (f.name_en || f.name_fr)) || f.scientific || '';
const secondaryName = (f) => (lang === 'fr' ? (f.name_en || '') : (f.name_fr || ''));
const placeLabel = (f) => [countryLabel(f), f.place].filter(Boolean).join(' · ') || '';
const nextNum = (gallery) => state.fish.filter((f) => f.gallery === gallery && f.status === 'caught').reduce((m, f) => Math.max(m, f.num || 0), 0) + 1;

/* ---------------- Supabase client (REST + Auth, no SDK) ---------------- */
let session = null;        // {access_token, refresh_token, expires_at, user_id, email}
let adminVerified = false;
let loginError = '';       // i18n key of the last login problem ('' = none)
let syncing = false;
try { const rawS = localStorage.getItem(SESSION_KEY); if (rawS) session = JSON.parse(rawS); } catch (e) {}
function saveSession() {
  try { if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session)); else localStorage.removeItem(SESSION_KEY); } catch (e) {}
}
function sbHeaders(token) {
  return { apikey: SB_ANON, Authorization: 'Bearer ' + (token || SB_ANON), 'Content-Type': 'application/json' };
}
function fetchT(url, opts, ms) {
  opts = opts || {};
  let ctrl = null;
  if (typeof AbortController !== 'undefined') { ctrl = new AbortController(); opts.signal = ctrl.signal; }
  const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms || 10000);
  return fetch(url, opts).finally(() => clearTimeout(timer));
}
async function sbGet(path, token) {
  const r = await fetchT(SB_URL + path, { headers: sbHeaders(token) }, 9000);
  if (!r.ok) throw new Error('Supabase GET ' + r.status);
  return r.json();
}

/* ----- row mapping: Supabase -> app fish model ----- */
/* Known endemics (audit 1 Dec 2026, checklist; Cottus girardi removed
   7 Dec 2026 — not a strict endemic: Potomac basin + James/Cowpasture;
   Cottus immaculatus removed 8 Dec 2026 — no longer a strict endemic:
   established in Connecticut since 2002, introduced population, in
   addition to its native Ozarks range):
   the form checkbox ticks itself when the scientific name matches one
   of these. The checkered sculpin (Cottus sp., undescribed, Rt 30) has
   no usable scientific name, so it is covered by the manual checkbox
   only. Extinct endemics (Sander glaucus, Coregonus johannae) are not
   listed. */
const ENDEMIC_SCI = new Set(['moxostoma hubbsi', 'percina bimaculata', 'catostomus utawana', 'coregonus nipigon']);
function isKnownEndemic(sci) { return ENDEMIC_SCI.has(norm(String(sci || ''))); }
function designationOf(f) { if (!f || f.gallery !== 'subspecies') return ''; if (f.designation) return f.designation; if (f.category === 'Variant' || f.category === 'Subspecies') return f.category.toLowerCase(); return 'variant'; }
function designationLabel(f) { const d = designationOf(f); return d === 'subspecies' ? 'Subspecies' : (d === 'variant' ? 'Variant' : ''); }
function mapSpeciesRow(r) {
  const gallery = (r.category === 'hybrid' || r.category === 'hybrids') ? 'hybrids' : ((r.category === 'variant' || r.category === 'subspecies') ? 'subspecies' : (r.category || 'main'));
  const designation = gallery === 'subspecies' ? (r.category === 'variant' || ['carassius auratus', 'cyprinus carpio ssp. carpio'].includes(norm(r.scientific_name || '')) ? 'variant' : 'subspecies') : '';
  const water = r.water_type ? (r.water_type.charAt(0).toUpperCase() + r.water_type.slice(1)) : '';
  let country = r.country || '', place = r.place || '';
  if (!country && !place && r.location) { const p = parseLocation(r.location); country = p.country; place = p.place; }
  return {
    id: 'db-' + r.id, dbId: r.id, num: r.capture_number != null ? r.capture_number : null, quest: null,
    gallery, designation, category: gallery === 'subspecies' ? (designation === 'subspecies' ? 'Subspecies' : 'Variant') : water, water: water || 'Freshwater',
    name_en: r.english_name || '', name_fr: r.french_name || '', local: r.local_name || '', scientific: r.scientific_name || '',
    family: r.family || '', date: r.capture_date || '', country, place,
    notes: r.notes || '', photo: r.image_url || null, inaturalist: r.inaturalist_url || '',
    status: 'caught', suggested_place: '', when: '', endemic: !!r.is_endemic
  };
}
function mapMissingRow(r) {
  const m = /^\[([^\]]+)\]\s*/.exec(r.french_name || '');
  /* Regions the species occurs in (Supabase column `regions`, comma
     separated). Fallback Québec when the column is not filled yet. */
  const regions = r.regions ? String(r.regions).split(',').map((s) => s.trim()).filter(Boolean) : ['Québec'];
  const countries = countriesFor(regions);
  return {
    id: 'dbm-' + r.id, dbId: r.id, num: null, quest: m ? m[1] : '', gallery: 'missing', category: 'Freshwater', water: 'Freshwater',
    name_en: r.english_name || '', name_fr: m ? String(r.french_name).slice(m[0].length) : (r.french_name || ''), local: r.local_name || '',
    scientific: r.scientific_name || '', family: r.family || '', date: '', country: countries[0] || '', countries, place: '',
    notes: r.notes || '', photo: r.image_url || null, inaturalist: '', status: 'missing', priority: !!r.is_priority, prioritySw: !!r.is_priority_sw, prioritySwOrder: r.priority_sw_order != null ? r.priority_sw_order : null,
    suggested_place: '', when: '', regions,
    sw_regions: r.sw_regions ? String(r.sw_regions).split(',').map((x) => x.trim()).filter(Boolean) : []
  };
}
/* Road-trip missing species (table missing_rt): same shape as a QC quest,
   but gallery 'missing_rt' — NEVER 'missing', or the Québec counter
   (qcCount, via missingAll) would count them. The quest field carries
   the Rt code, so the shared number sort works on both galleries. */
function mapMissingRtRow(r) {
  const regions = r.regions ? String(r.regions).split(',').map((s) => s.trim()).filter(Boolean) : [];
  const countries = countriesFor(regions);
  return {
    id: 'dbr-' + r.id, dbId: r.id, num: null, quest: String(r.rt_code), gallery: 'missing_rt', category: 'Freshwater', water: 'Freshwater',
    name_en: r.name_en || '', name_fr: r.name_fr || '', local: r.local_name || '',
    scientific: r.scientific_name || '', family: r.family || '', date: '', country: countries[0] || '', countries, place: '',
    notes: r.notes || '', photo: r.photo || null, inaturalist: '', status: 'missing', priority: !!r.is_priority, prioritySw: !!r.is_priority_sw, prioritySwOrder: r.priority_sw_order != null ? r.priority_sw_order : null,
    suggested_place: '', when: '', endemic: !!r.is_endemic, regions,
    sw_regions: r.sw_regions ? String(r.sw_regions).split(',').map((x) => x.trim()).filter(Boolean) : []
  };
}
/* Saltwater missing species (table missing_sw): gallery 'missing_sw',
   quest carries the full SW code (« SWa 44 »), zone its origin zone.
   regions = saltwater regions of presence. Qc/Rt mirrors are NOT here:
   they stay their single freshwater fiche carrying sw_regions. */
function mapMissingSwRow(r) {
  const regions = r.regions ? String(r.regions).split(',').map((x) => x.trim()).filter(Boolean) : [];
  const countries = countriesFor(regions);
  return {
    id: 'dbsw-' + r.id, dbId: r.id, num: null, quest: String(r.sw_code || ''), gallery: 'missing_sw', category: 'Saltwater', water: 'Saltwater',
    name_en: r.name_en || '', name_fr: r.name_fr || '', local: r.local_name || '',
    scientific: r.scientific_name || '', family: r.family || '', date: '', country: countries[0] || '', countries, place: '',
    notes: r.notes || '', photo: r.photo || null, inaturalist: '', status: 'missing', priority: !!r.is_priority, prioritySw: !!r.is_priority_sw, prioritySwOrder: r.priority_sw_order != null ? r.priority_sw_order : null,
    suggested_place: '', when: '', endemic: !!r.is_endemic, regions, sw_regions: regions, zone: r.zone || ''
  };
}
function mapMissingVRow(r) {
  const regions = r.regions ? String(r.regions).split(',').map((x) => x.trim()).filter(Boolean) : [];
  const countries = countriesFor(regions);
  return {
    id: 'dbv-' + r.id, dbId: r.id, num: null, quest: String(r.v_code), gallery: 'missing_v', category: 'Freshwater', water: 'Freshwater',
    name_en: r.name_en || '', name_fr: r.name_fr || '', local: r.local_name || '',
    scientific: r.scientific_name || '', family: r.family || '', date: '', country: countries[0] || '', countries, place: '',
    notes: r.notes || '', photo: r.photo || null, inaturalist: '', status: 'missing', priority: !!r.is_priority, prioritySw: !!r.is_priority_sw, prioritySwOrder: r.priority_sw_order != null ? r.priority_sw_order : null,
    suggested_place: '', when: '', endemic: !!r.is_endemic, regions
  };
}
/* Temporary missing species (table missing_tmp): a local's tip noted on
   the spot, public with a Tmp code and an "information to validate"
   note, outside the Qc/Rt counters until checked and converted. */
function mapMissingTmpRow(r) {
  const regions = r.regions ? String(r.regions).split(',').map((x) => x.trim()).filter(Boolean) : [];
  const countries = countriesFor(regions);
  const water = r.water_type || 'Freshwater';
  return {
    id: 'dbt-' + r.id, dbId: r.id, num: null, quest: String(r.tmp_code), gallery: 'missing_tmp', category: water, water,
    name_en: r.name_en || '', name_fr: r.name_fr || '', local: r.local_name || '',
    scientific: r.scientific_name || '', family: r.family || '', date: '', country: countries[0] || '', countries, place: '',
    notes: r.notes || '', photo: r.photo || null, inaturalist: '', status: 'missing', priority: false, prioritySw: false, prioritySwOrder: null,
    suggested_place: '', when: '', regions
  };
}
/* Pending catches published on the site as "Unconfirmed": same columns as
   species, minus the capture number (assigned only on confirmation). */
function mapPendingRow(r) {
  const gallery = (r.category === 'hybrid' || r.category === 'hybrids') ? 'hybrids' : ((r.category === 'variant' || r.category === 'subspecies') ? 'subspecies' : (r.category || 'main'));
  const designation = gallery === 'subspecies' ? (r.category === 'variant' || ['carassius auratus', 'cyprinus carpio ssp. carpio'].includes(norm(r.scientific_name || '')) ? 'variant' : 'subspecies') : '';
  const water = r.water_type ? (r.water_type.charAt(0).toUpperCase() + r.water_type.slice(1)) : '';
  let country = r.country || '', place = r.place || '';
  if (!country && !place && r.location) { const p = parseLocation(r.location); country = p.country; place = p.place; }
  return {
    id: 'dbp-' + r.id, dbId: r.id, num: null, quest: null,
    gallery, designation, category: gallery === 'subspecies' ? (designation === 'subspecies' ? 'Subspecies' : 'Variant') : water, water: water || 'Freshwater',
    name_en: r.english_name || '', name_fr: r.french_name || '', local: r.local_name || '', scientific: r.scientific_name || '',
    family: r.family || '', date: r.capture_date || '', country, place,
    notes: r.notes || '', photo: r.image_url || null, inaturalist: r.inaturalist_url || '',
    status: 'pending', suggested_place: '', when: '', endemic: !!r.is_endemic
  };
}
let serverBackup = null; /* {at, count} of the last backup, shared by all devices via app_meta */
let serverTargets = null; /* {lifelist, qcTarget} — admin-set goals, shared the same way */
function statTargets() { return state.statTargets || { lifelist: 75, qcTarget: 117 }; }
/* Québec count is automatic: goal minus the remaining Missing QC quests
   (39 = 117 − 78, X1–X4 included — verified against his Excel/checklist). */
function qcCount() { return Math.max(0, statTargets().qcTarget - missingAll().length); }
async function fetchLiveDataset() {
  const species = await sbGet('/rest/v1/species?select=*');
  const missing = await sbGet('/rest/v1/missing_species?select=*');
  /* Pending catches, published as "Unconfirmed" (a new table may not
     exist on an old deploy: an empty list then, never a crash). */
  let pend = [];
  try { pend = await sbGet('/rest/v1/pending_species?select=*'); } catch (e) { pend = []; }
  /* Road-trip missing species: if the table does not exist yet (before the
     SQL runs), an empty list — never a crash, like pending. */
  let rt = [];
  try { rt = await sbGet('/rest/v1/missing_rt?select=*'); } catch (e) { rt = []; }
  let tmp = [];
  try { tmp = await sbGet('/rest/v1/missing_tmp?select=*'); } catch (e) { tmp = []; }
  let vv = [];
  try { vv = await sbGet('/rest/v1/missing_v?select=*'); } catch (e) { vv = []; }
  let sw = [];
  try { sw = await sbGet('/rest/v1/missing_sw?select=*'); } catch (e) { sw = []; }
  try {
    const meta = await sbGet('/rest/v1/app_meta?select=*');
    const row = (meta || []).find((m) => m.key === 'last_backup');
    serverBackup = row && row.value ? row.value : null;
    const trow = (meta || []).find((m) => m.key === 'stat_targets');
    serverTargets = trow && trow.value ? trow.value : null;
  } catch (e) { /* app_meta unavailable: keep the local markers */ }
  /* Guestbook: approved messages are public (anon SELECT). Unapproved
     ones only reach an admin (the anon policy hides them), so the
     moderation list is fetched with the admin token when signed in. */
  let gb = [];
  try { gb = await sbGet('/rest/v1/guestbook?select=*&approved=eq.true&order=created_at.desc'); } catch (e) { gb = []; }
  const mapGb = (r) => ({ id: r.id, name: r.name || '', message: r.message || '', contact: r.contact || '', created_at: r.created_at || '' });
  /* A message whose deletion is still queued must not resurrect from the
     live copy while its delete waits to sync (same rule as fish deletes). */
  const gbDeleted = new Set((state.outbox || []).filter((o) => o.kind === 'guestbookDelete' || (o.kind === 'trashDelete' && o.table === 'guestbook')).map((o) => String(o.dbId)));
  state.guestbook = (gb || []).map(mapGb).filter((g) => !gbDeleted.has(String(g.id)));
  if (session && adminVerified) {
    try {
      const pend = await sbGet('/rest/v1/guestbook?select=*&approved=eq.false&order=created_at.asc', session.access_token);
      state.guestbookPending = (pend || []).map(mapGb).filter((g) => !gbDeleted.has(String(g.id)));
    } catch (e) { /* moderation list stays as-is */ }
  }
  if (session && adminVerified) {
    try {
      const tr = await sbGet('/rest/v1/trash?select=*&order=deleted_at.desc', session.access_token);
      const gone = new Set((state.outbox || []).filter((o) => o.kind === 'restoreTrash' || o.kind === 'purgeTrash').map((o) => String(o.trashId)));
      state.trash = (tr || []).filter((x) => !gone.has(String(x.id)));
      const cutoff = Date.now() - 30 * 86400000;
      state.trash.filter((x) => new Date(x.deleted_at).getTime() < cutoff).forEach((x) => {
        state.outbox.push({ kind: 'purgeTrash', trashId: x.id, photoFile: storageFileNameFromUrl(x.payload && (x.payload.image_url || x.payload.photo)) });
      });
      state.trash = state.trash.filter((x) => new Date(x.deleted_at).getTime() >= cutoff);
    } catch (e) { /* trash unavailable: keep local copy */ }
  }
  try {
    const vs = await sbGet('/rest/v1/visit_stats?select=total&id=eq.1');
    if (Array.isArray(vs) && vs[0] && typeof vs[0].total === 'number') state.visits = vs[0].total;
  } catch (e) { /* counter stays as-is */ }
  return { fish: species.map(mapSpeciesRow).concat((pend || []).map(mapPendingRow)).concat(missing.map(mapMissingRow)).concat(rt.map(mapMissingRtRow)).concat(vv.map(mapMissingVRow)).concat(tmp.map(mapMissingTmpRow)).concat(sw.map(mapMissingSwRow)) };
}

/* ----- visitor counter (one counted visit per device per day) -----
   A device holding an admin session never counts (the owner browsing his
   own site is not a visitor). The RPC bumps the single visit_stats row;
   the total is shown only in the Admin panel, never on the public site. */
async function countVisit() {
  try {
    if (session || adminUnlocked) return;
    const key = 'ozbakVisitDay';
    if (localStorage.getItem(key) === todayLocalISO()) return;
    const r = await fetchT(SB_URL + '/rest/v1/rpc/bump_visits', { method: 'POST', headers: sbHeaders() }, 9000);
    if (r.ok) { localStorage.setItem(key, todayLocalISO()); if (typeof state.visits === 'number') state.visits += 1; }
  } catch (e) { /* offline: the visit simply is not counted */ }
}

/* ----- auth (Supabase Auth, email + password) ----- */
async function sbSignIn(email, password) {
  loginError = '';
  try {
    const r = await fetchT(SB_URL + '/auth/v1/token?grant_type=password',
      { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ email, password }) }, 12000);
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || !data.access_token) { loginError = 'login_failed'; return false; }
    session = {
      access_token: data.access_token, refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
      user_id: data.user && data.user.id, email: data.user && data.user.email
    };
    saveSession();
    if (!(await sbCheckAdmin())) { sbSignOut(); loginError = 'not_admin'; return false; }
    return true;
  } catch (e) { loginError = 'login_failed'; return false; }
}
async function sbCheckAdmin() {
  adminVerified = false;
  if (session) {
    try {
      const rows = await sbGet('/rest/v1/user_roles?select=role&user_id=eq.' + encodeURIComponent(session.user_id), session.access_token);
      adminVerified = Array.isArray(rows) && rows.some((x) => x.role === 'admin');
    } catch (e) { adminVerified = false; }
  }
  adminUnlocked = adminVerified;
  return adminVerified;
}
async function sbRefreshToken() {
  if (!session || !session.refresh_token) return false;
  try {
    const r = await fetchT(SB_URL + '/auth/v1/token?grant_type=refresh_token',
      { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ refresh_token: session.refresh_token }) }, 12000);
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || !data.access_token) return false;
    session.access_token = data.access_token;
    if (data.refresh_token) session.refresh_token = data.refresh_token;
    session.expires_at = Date.now() + (data.expires_in || 3600) * 1000;
    saveSession();
    return true;
  } catch (e) { return false; }
}
async function sbEnsureToken() {
  if (!session) return false;
  if (session.expires_at && session.expires_at - Date.now() > 60000) return true;
  if (await sbRefreshToken()) return true;
  sbSignOut();
  return false;
}
function sbSignOut() { session = null; adminVerified = false; adminUnlocked = false; saveSession(); bioClearUnlocked(); }
async function restoreSession() {
  if (!session) return;
  const was = adminUnlocked;
  if (await sbEnsureToken()) await sbCheckAdmin();
  /* A restored session skips the login form, so the first dataset fetch
     (in initApp) ran before the admin check: the moderation list was
     never fetched with the admin token. Re-fetch once admin is verified,
     before the render below, so the guestbook moderation is filled. */
  if (adminUnlocked) { try { await refreshDataset(); saveState(); } catch (e) {} }
  if (adminUnlocked !== was) render();
  if (adminUnlocked) processOutbox(false);
}

/* ----- writes (admin JWT) ----- */
/* Local calendar day as YYYY-MM-DD, from the device's own clock
   (getFullYear/getMonth/getDate with zero-padding — NOT toISOString(),
   which is UTC and can be off by a day in the evening). */
function todayLocalISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function speciesPayload(f) {
  const water = String(f.water || ((f.category === 'Variant' || f.category === 'Subspecies') ? 'Freshwater' : f.category) || 'Freshwater').toLowerCase();
  return {
    scientific_name: f.scientific, english_name: f.name_en, french_name: f.name_fr,
    local_name: f.local || null,
    family: f.family || null, water_type: water,
    category: f.gallery === 'hybrids' ? 'hybrid' : (f.gallery === 'subspecies' ? (designationOf(f) || 'variant') : (f.gallery || 'main')),
    capture_number: f.num != null ? f.num : null,
    /* capture_date is NOT NULL in Supabase (Lovable schema): sending null
       is rejected (400 / SQLSTATE 23502) and the outbox op would retry
       forever. An empty form date therefore falls back to the
       publication day — the owner's rule — while an existing date is
       never overwritten. This payload builder is the single choke point
       for both INSERT and PATCH, so the fallback covers every write. */
    capture_date: f.date || todayLocalISO(),
    location: composeLocation(f.country, f.place),
    country: f.country || null, place: f.place || null,
    notes: f.notes || null,
    image_url: f.photo && !isDataUrl(f.photo) ? f.photo : null,
    inaturalist_url: f.inaturalist || null, is_endemic: !!f.endemic
  };
}
/* Same payload as a confirmed catch, without the capture number — the
   pending_species table has no capture_number column. */
function pendingPayload(f) {
  const p = speciesPayload(f);
  delete p.capture_number;
  return p;
}
async function sbWrite(method, path, body, prefer) {
  if (!(await sbEnsureToken())) throw new Error('not signed in');
  const headers = sbHeaders(session.access_token);
  if (prefer) headers.Prefer = prefer;
  const r = await fetchT(SB_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined }, 20000);
  if (!r.ok) throw new Error('Supabase write ' + r.status);
  const txt = await r.text();
  return txt ? JSON.parse(txt) : null;
}
async function uploadPhoto(dataUrl) {
  if (!(await sbEnsureToken())) throw new Error('not signed in');
  const blob = dataURLtoBlob(dataUrl);
  const name = Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.jpg';
  const r = await fetchT(SB_URL + '/storage/v1/object/species-images/' + name,
    { method: 'POST', headers: { apikey: SB_ANON, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'image/jpeg' }, body: blob }, 30000);
  if (!r.ok) throw new Error('photo upload ' + r.status);
  return SB_URL + '/storage/v1/object/public/species-images/' + name;
}

/* ----- offline outbox + sync runner ----- */
function queueOp(op) { state.outbox.push(op); saveState(); processOutbox(false); }
function queueInsert(localFish, opts) {
  opts = opts || {};
  const snap = Object.assign({}, localFish);
  const photoDataUrl = isDataUrl(snap.photo) ? snap.photo : null;
  if (photoDataUrl) snap.photo = null;
  queueOp({ kind: 'insert', localId: localFish.id, fish: snap, photoDataUrl, transferDbId: opts.transferDbId || null, transferTable: opts.transferTable || 'missing_species', insertedDbId: null });
}
function queueInsertPending(localFish, opts) {
  opts = opts || {};
  const snap = Object.assign({}, localFish);
  const photoDataUrl = isDataUrl(snap.photo) ? snap.photo : null;
  if (photoDataUrl) snap.photo = null;
  queueOp({ kind: 'insertPending', localId: localFish.id, fish: snap, photoDataUrl, transferDbId: opts.transferDbId || null, transferTable: opts.transferTable || 'missing_species', insertedDbId: null });
}
function queueUpdate(fish, snap, photoDataUrl, shiftOps) {
  (shiftOps || []).forEach((op) => state.outbox.push(op));
  const queued = state.outbox.find((o) => o.kind === 'insert' && o.localId === fish.id);
  if (queued) { // not in Supabase yet: fold the edit into its pending insert
    Object.assign(queued.fish, snap);
    if (photoDataUrl) { queued.photoDataUrl = photoDataUrl; queued.fish.photo = null; }
  } else if (fish.dbId) {
    state.outbox.push({ kind: 'update', dbId: fish.dbId, fish: snap, photoDataUrl: photoDataUrl || null });
  }
  saveState();
  processOutbox(false);
}
/* ----- protected delete (caught fish) ----- */
/* Anti-misclick safety: the admin must type the fish's exact capture
   number to arm the final delete button — two deliberate steps, and no
   native confirm() anywhere. Pure helper so it stays unit-testable. */
function deleteCodeMatches(fish, typed) {
  if (!fish || fish.num == null) return false;
  return String(typed == null ? '' : typed).trim() === String(fish.num).trim();
}
/* Photo file name inside the species-images bucket, derived from its
   public URL (null when the photo does not point at that bucket). */
function storageFileNameFromUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const marker = '/storage/v1/object/public/species-images/';
  const i = url.indexOf(marker);
  if (i < 0) return null;
  const name = decodeURIComponent(url.slice(i + marker.length).split('?')[0].split('#')[0]).trim();
  return name || null;
}
function deleteCaughtFish(f) {
  state.fish = state.fish.filter((x) => x.id !== f.id);
  if (f.dbId) {
    /* Numbers are NOT renumbered: the other fish keep theirs. If the
       deleted fish held the highest number of its gallery, nextNum()
       (max + 1) may hand that number to the next catch — intended. */
    queueOp({ kind: 'trashDelete', table: 'species', dbId: f.dbId, label: '#' + (f.num || '?') + ' · ' + primaryName(f), payload: speciesPayload(f), trashId: null });
  } else {
    /* Local-only fish (never synced — its insert is still queued): drop
       the queued op(s) for it and forget it locally. No server call
       exists to make. */
    state.outbox = state.outbox.filter((o) => o.localId !== f.id);
    saveState();
  }
}
async function executeOp(op) {
  /* Invariant: a photo-bearing op is never degraded into a photo-less
     write. uploadPhoto() must succeed BEFORE any species POST/PATCH runs;
     if it throws, processOutbox leaves the op queued (photo intact) and
     records a visible sync error instead of silently dropping the photo. */
  if (op.kind === 'insert') {
    if (!op.insertedDbId) {
      const f = Object.assign({}, op.fish);
      if (op.photoDataUrl) f.photo = await uploadPhoto(op.photoDataUrl);
      const rows = await sbWrite('POST', '/rest/v1/species', speciesPayload(f), 'return=representation');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) {
        op.insertedDbId = row.id;
        const local = state.fish.find((x) => x.id === op.localId);
        if (local) { local.dbId = row.id; local.id = 'db-' + row.id; if (row.image_url) local.photo = row.image_url; }
        saveState(); // remember the insert succeeded before the transfer delete runs
      }
    }
    /* Transfer: delete the source missing row — from missing_species for a
       QC quest, from missing_rt for a road-trip species. */
    if (op.transferDbId) await sbWrite('DELETE', '/rest/v1/' + (op.transferTable || 'missing_species') + '?id=eq.' + op.transferDbId, null);
  } else if (op.kind === 'update') {
    const f = Object.assign({}, op.fish);
    if (op.photoDataUrl) f.photo = await uploadPhoto(op.photoDataUrl);
    await sbWrite('PATCH', '/rest/v1/species?id=eq.' + op.dbId, speciesPayload(f));
  } else if (op.kind === 'backupMark') {
    await sbWrite('POST', '/rest/v1/app_meta', { key: 'last_backup', value: { at: op.at, count: op.count }, updated_at: new Date(op.at).toISOString() }, 'resolution=merge-duplicates');
  } else if (op.kind === 'targetsMark') {
    await sbWrite('POST', '/rest/v1/app_meta', { key: 'stat_targets', value: op.value, updated_at: new Date().toISOString() }, 'resolution=merge-duplicates');
  } else if (op.kind === 'priority') {
    /* Priority star: QC quests patch missing_species, road-trip quests
       patch missing_rt. Ops queued before this change carry no gallery
       and default to missing_species (backward compatible). */
    await sbWrite('PATCH', '/rest/v1/' + (op.gallery === 'missing_rt' ? 'missing_rt' : op.gallery === 'missing_v' ? 'missing_v' : op.gallery === 'missing_sw' ? 'missing_sw' : 'missing_species') + '?id=eq.' + op.dbId, { is_priority: op.value });
  } else if (op.kind === 'prioritySw') {
    /* Saltwater priority is its OWN star (is_priority_sw + display
       order), independent of the Québec/Voyages star: a Rt mirror can
       sit in the Saltwater top 5 without leaving the Voyages list. */
    await sbWrite('PATCH', '/rest/v1/' + (op.gallery === 'missing_rt' ? 'missing_rt' : op.gallery === 'missing_v' ? 'missing_v' : op.gallery === 'missing_sw' ? 'missing_sw' : 'missing_species') + '?id=eq.' + op.dbId, { is_priority_sw: op.value, priority_sw_order: op.order });
  } else if (op.kind === 'patchNum') {
    await sbWrite('PATCH', '/rest/v1/species?id=eq.' + op.dbId, { capture_number: op.num });
  } else if (op.kind === 'insertPending') {
    /* Publish a pending catch as "Unconfirmed": same photo-first invariant
       as a confirmed insert, then the pending row (no capture number). */
    if (!op.insertedDbId) {
      const f = Object.assign({}, op.fish);
      if (op.photoDataUrl) f.photo = await uploadPhoto(op.photoDataUrl);
      const rows = await sbWrite('POST', '/rest/v1/pending_species', pendingPayload(f), 'return=representation');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) {
        op.insertedDbId = row.id;
        const local = state.fish.find((x) => x.id === op.localId);
        if (local) { local.dbId = row.id; local.id = 'dbp-' + row.id; if (row.image_url) local.photo = row.image_url; }
        saveState();
      }
    }
    /* Transfer: delete the source missing row — from missing_species for a
       QC quest, from missing_rt for a road-trip species. */
    if (op.transferDbId) await sbWrite('DELETE', '/rest/v1/' + (op.transferTable || 'missing_species') + '?id=eq.' + op.transferDbId, null);
  } else if (op.kind === 'confirmPending') {
    /* Confirmation moves a pending row to the species table: insert first
       (recorded in insertedDbId so a retry never duplicates it), then
       delete the pending row. */
    if (!op.insertedDbId) {
      const f = Object.assign({}, op.fish);
      if (op.photoDataUrl) f.photo = await uploadPhoto(op.photoDataUrl);
      const rows = await sbWrite('POST', '/rest/v1/species', speciesPayload(f), 'return=representation');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) {
        op.insertedDbId = row.id;
        const local = state.fish.find((x) => x.id === op.localId);
        if (local) { local.dbId = row.id; local.id = 'db-' + row.id; if (row.image_url) local.photo = row.image_url; }
        saveState();
      }
    }
    await sbWrite('DELETE', '/rest/v1/pending_species?id=eq.' + op.dbId, null);
  } else if (op.kind === 'updatePending') {
    const f = Object.assign({}, op.fish);
    if (op.photoDataUrl) f.photo = await uploadPhoto(op.photoDataUrl);
    await sbWrite('PATCH', '/rest/v1/pending_species?id=eq.' + op.dbId, pendingPayload(f));
  } else if (op.kind === 'deletePending') {
    await sbWrite('DELETE', '/rest/v1/pending_species?id=eq.' + op.dbId, null);
    if (op.photoFile) await deletePhotoFile(op.photoFile);
  } else if (op.kind === 'delete') {
    /* The species row is the source of truth: if this DELETE fails, the
       throw leaves the op queued and surfaces a sync error (the photo
       cleanup below is then never attempted). */
    await sbWrite('DELETE', '/rest/v1/species?id=eq.' + op.dbId, null);
    if (op.photoFile) await deletePhotoFile(op.photoFile);
  } else if (op.kind === 'insertTmp') {
    if (!op.insertedDbId) {
      const payload = Object.assign({}, op.payload);
      if (op.photoDataUrl) payload.photo = await uploadPhoto(op.photoDataUrl);
      const rows = await sbWrite('POST', '/rest/v1/missing_tmp', payload, 'return=representation');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) {
        op.insertedDbId = row.id;
        const local = state.fish.find((x) => x.id === op.localId);
        if (local) { local.dbId = row.id; local.id = 'dbt-' + row.id; if (row.photo) local.photo = row.photo; }
        saveState();
      }
    }
  } else if (op.kind === 'convertTmp') {
    if (!op.insertedDbId) {
      const rows = await sbWrite('POST', '/rest/v1/' + op.table, op.payload, 'return=representation');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) { op.insertedDbId = row.id; saveState(); }
    }
    if (op.tmpDbId) await sbWrite('DELETE', '/rest/v1/missing_tmp?id=eq.' + op.tmpDbId, null);
  } else if (op.kind === 'localName') {
    await sbWrite('PATCH', '/rest/v1/' + op.table + '?id=eq.' + op.dbId, { local_name: op.value || null });
  } else if (op.kind === 'swRegions') {
    /* Saltwater regions edit: mirrors patch sw_regions on their single
       freshwater fiche; SW fiches patch their regions column. */
    const patch = {}; patch[op.column || 'sw_regions'] = op.value || null;
    await sbWrite('PATCH', '/rest/v1/' + op.table + '?id=eq.' + op.dbId, patch);
  } else if (op.kind === 'deleteTmp') {
    await sbWrite('DELETE', '/rest/v1/missing_tmp?id=eq.' + op.dbId, null);
  } else if (op.kind === 'trashDelete') {
    if (!op.trashId) {
      const rows = await sbWrite('POST', '/rest/v1/trash', { kind: op.table, label: op.label || '', payload: op.payload }, 'return=representation');
      const row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) { op.trashId = row.id; saveState(); }
    }
    await sbWrite('DELETE', '/rest/v1/' + op.table + '?id=eq.' + op.dbId, null);
  } else if (op.kind === 'restoreTrash') {
    if (!op.restored) {
      await sbWrite('POST', '/rest/v1/' + op.table, op.payload, 'return=representation');
      op.restored = true; saveState();
    }
    await sbWrite('DELETE', '/rest/v1/trash?id=eq.' + op.trashId, null);
  } else if (op.kind === 'purgeTrash') {
    await sbWrite('DELETE', '/rest/v1/trash?id=eq.' + op.trashId, null);
    if (op.photoFile) await deletePhotoFile(op.photoFile);
  } else if (op.kind === 'guestbookApprove') {
    await sbWrite('PATCH', '/rest/v1/guestbook?id=eq.' + op.dbId, { approved: true });
  } else if (op.kind === 'guestbookDelete') {
    await sbWrite('DELETE', '/rest/v1/guestbook?id=eq.' + op.dbId, null);
  }
}
/* Best-effort photo cleanup, only after the row is gone. Any failure is
   swallowed on purpose: an orphaned image file harms nothing, and it must
   never fail the op or raise a sync error. */
async function deletePhotoFile(name) {
  try {
    if (await sbEnsureToken()) {
      await fetchT(SB_URL + '/storage/v1/object/species-images',
        { method: 'DELETE', headers: sbHeaders(session.access_token), body: JSON.stringify({ prefixes: [name] }) }, 20000);
    }
  } catch (e) { /* orphaned photo file: harmless */ }
}
function mayAutoSync() {
  if (!session || !adminVerified) return false;
  if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return false;
  if (state.syncMode === 'blocked') return false;
  if (state.syncMode === 'wifi') {
    const c = (typeof navigator !== 'undefined' && navigator) ? navigator.connection : null;
    if (c && c.type === 'cellular') return false; // known cellular: wait for Wi-Fi
  }
  return true; // 'both' (Wi-Fi + mobile), or Wi-Fi mode with an unknown connection (desktop/Firefox)
}
async function processOutbox(force) {
  if (syncing || !state || !state.outbox || !state.outbox.length) return;
  if (!session || !adminVerified) return;
  if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return;
  if (!force && !mayAutoSync()) return;
  syncing = true;
  let didWork = false;
  let syncFailed = false;
  while (state.outbox.length) {
    const op = state.outbox[0];
    try { await executeOp(op); state.outbox.shift(); didWork = true; saveState(); }
    catch (e) {
      /* No silent failures: the op stays queued (photo intact) and the
         problem becomes visible in the Admin panel until a full drain. */
      syncFailed = true;
      state.syncError = { message: e && e.message ? String(e.message) : String(e || 'Unknown error'), at: Date.now() };
      saveState();
      break; // leave the rest queued for the next opportunity
    }
  }
  syncing = false;
  if (!syncFailed && !state.outbox.length && state.syncError) { state.syncError = null; saveState(); }
  if (didWork) { try { await refreshDataset(); } catch (e) {} saveState(); }
  if (route.name === 'admin') render();
}
async function refreshDataset() {
  const live = await fetchLiveDataset();
  const unsynced = state.fish.filter((f) => ((f.status === 'caught' || f.status === 'pending') || f.gallery === 'missing_tmp') && !f.dbId && String(f.id).indexOf('local-') === 0);
  /* A fish whose deletion is still queued must not resurrect from the
     live copy while its delete waits to sync. */
  const pendingDeletes = new Set(state.outbox.filter((o) => o.kind === 'delete').map((o) => o.dbId));
  const pendingPendingDeletes = new Set(state.outbox.filter((o) => o.kind === 'deletePending' || (o.kind === 'trashDelete' && o.table === 'pending_species')).map((o) => o.dbId));
  /* A missing fish whose transfer is still queued must not resurrect from
     the live copy while its delete waits to sync (QC and Rt alike: the
     transfer op carries the source table in transferTable). */
  const pendingTransfers = new Set(state.outbox.filter((o) => o.transferDbId).map((o) => (o.transferTable || 'missing_species') + ':' + String(o.transferDbId)));
  const pendingTmpDeletes = new Set(state.outbox.filter((o) => o.kind === 'deleteTmp' || (o.kind === 'trashDelete' && o.table === 'missing_tmp')).map((o) => String(o.dbId)));
  state.fish = live.fish.filter((f) => !pendingDeletes.has(f.dbId) && !(f.status === 'pending' && pendingPendingDeletes.has(f.dbId)) && !(f.status === 'missing' && pendingTransfers.has(tableForGallery(f.gallery) + ':' + String(f.dbId))) && !(f.gallery === 'missing_tmp' && pendingTmpDeletes.has(String(f.dbId)))).concat(unsynced);
  state.dataSource = 'live';
  /* The shared backup marker wins when it is the newest: one backup on any
     device clears the reminder dot on every device. */
  if (serverBackup && serverBackup.at && serverBackup.at > (state.lastBackup || 0)) {
    state.lastBackup = serverBackup.at;
    state.backupCount = serverBackup.count || 0;
  }
  /* The shared goals win when present: one admin change applies everywhere. */
  if (serverTargets && typeof serverTargets.lifelist === 'number') state.statTargets = serverTargets;
}

/* ---------------- state ----------------
   state = { fish, pending, outbox, syncMode, dataSource, syncError }
   - fish: last-good dataset (live Supabase when reachable, else the saved
     copy, else the bundled data.json seed) + locally added unsynced fish.
   - pending: S10 pending-confirmation catches — LOCAL-ONLY, never sent
     to Supabase until the owner confirms them.
   - outbox: confirmed writes waiting for sync (persisted).
   - syncError: {message, at} of the last failed sync/save, shown in the
     Admin panel; cleared by the next fully successful outbox drain. */
function seedFromData(data) {
  const fish = [];
  const push = (arr, gallery) => (arr || []).forEach((x, i) => fish.push({
    id: gallery + '-' + i + '-' + slug(x.scientific), dbId: null, num: x.num ? parseInt(x.num, 10) : null,
    quest: null, gallery, designation: gallery === 'subspecies' ? String(x.category || 'Variant').toLowerCase() : '', category: x.category || '', water: x.category && x.category !== 'Variant' && x.category !== 'Subspecies' ? x.category : 'Freshwater',
    name_en: x.name_en || '', name_fr: x.name_fr || '', local: x.local || '',
    scientific: x.scientific || '', family: x.family || '', date: x.date || '', country: x.country || '',
    place: x.place || '', notes: x.notes || '', photo: x.photo || null, inaturalist: x.inaturalist || '',
    status: 'caught', suggested_place: '', when: '', endemic: !!x.endemic
  }));
  push(data.main, 'main'); push(data.subspecies, 'subspecies'); push(data.hybrids, 'hybrids');
  (data.missing_qc || []).forEach((x, i) => {
    const regions = x.regions ? String(x.regions).split(',').map((s) => s.trim()).filter(Boolean) : ['Québec'];
    const countries = countriesFor(regions);
    fish.push({
      id: 'missing-' + i + '-' + slug(x.scientific), dbId: null, num: null, quest: x.quest_num || '',
      gallery: 'missing', category: 'Freshwater', water: 'Freshwater', name_en: x.name_en || '', name_fr: x.name_fr || '', local: x.local || '',
      scientific: x.scientific || '', family: x.family || '', date: '', country: countries[0] || '', countries, place: '',
      notes: x.notes || '', photo: x.photo || null, inaturalist: '', status: 'missing', priority: !!x.priority, prioritySw: !!x.is_priority_sw, prioritySwOrder: x.priority_sw_order != null ? x.priority_sw_order : null,
      suggested_place: x.suggested_place || '', when: x.when || '', regions,
      sw_regions: x.sw_regions ? String(x.sw_regions).split(',').map((r) => r.trim()).filter(Boolean) : []
    });
  });
  /* Road-trip missing species (data.json missing_rt): same shape as a QC
     quest, gallery 'missing_rt' — never 'missing', or the Québec counter
     (qcCount, via missingAll) would count them. */
  (data.missing_rt || []).forEach((x, i) => {
    const regions = x.regions ? String(x.regions).split(',').map((s) => s.trim()).filter(Boolean) : [];
    const countries = countriesFor(regions);
    fish.push({
      id: 'missing-rt-' + i + '-' + slug(x.scientific), dbId: null, num: null, quest: String(x.rt_code),
      gallery: 'missing_rt', category: 'Freshwater', water: 'Freshwater', name_en: x.name_en || '', name_fr: x.name_fr || '', local: x.local || '',
      scientific: x.scientific || '', family: x.family || '', date: '', country: countries[0] || '', countries, place: '',
      notes: x.notes || '', photo: x.photo || null, inaturalist: '', status: 'missing', priority: !!x.is_priority, prioritySw: !!x.is_priority_sw, prioritySwOrder: x.priority_sw_order != null ? x.priority_sw_order : null,
      suggested_place: '', when: '', endemic: !!x.endemic, regions,
      sw_regions: x.sw_regions ? String(x.sw_regions).split(',').map((r) => r.trim()).filter(Boolean) : []
    });
  });
  /* Saltwater missing species (data.json missing_sw): gallery
     'missing_sw', quest = full SW code, mystery fish until drawings. */
  (data.missing_sw || []).forEach((x, i) => {
    const regions = Array.isArray(x.regions) ? x.regions : (x.regions ? String(x.regions).split(',').map((r) => r.trim()).filter(Boolean) : []);
    const countries = countriesFor(regions);
    fish.push({
      id: 'missing-sw-' + i + '-' + slug(x.scientific), dbId: null, num: null, quest: String(x.sw_code || ''),
      gallery: 'missing_sw', category: 'Saltwater', water: 'Saltwater', name_en: x.name_en || '', name_fr: x.name_fr || '', local: x.local || '',
      scientific: x.scientific || '', family: x.family || '', date: '', country: countries[0] || '', countries, place: '',
      notes: x.notes || '', photo: x.photo || null, inaturalist: '', status: 'missing', priority: !!x.is_priority, prioritySw: !!x.is_priority_sw, prioritySwOrder: x.priority_sw_order != null ? x.priority_sw_order : null,
      suggested_place: '', when: '', endemic: !!x.endemic, regions, sw_regions: regions, zone: x.zone || ''
    });
  });
  return { fish };
}
function saveState() {
  if (!state) return;
  const payload = (fish) => JSON.stringify({ fish, pending: state.pending, outbox: state.outbox, syncMode: state.syncMode, syncError: state.syncError || null, guestbook: state.guestbook || [], guestbookPending: state.guestbookPending || [], visits: state.visits, trash: state.trash || [] });
  try { localStorage.setItem(LS_KEY, payload(state.fish)); return; } catch (e) { /* fall through to the trimmed retry */ }
  /* Trimmed retry: pending catches and outbox ops (with their photos) are
     essential and are kept whole; only the re-fetchable dataset cache is
     reduced to the fish that exist nowhere else yet (unsynced local
     catches). Synced fish come back from Supabase / the bundled seed. */
  const unsynced = (state.fish || []).filter((f) => f && f.status === 'caught' && !f.dbId && String(f.id || '').indexOf('local-') === 0);
  try { localStorage.setItem(LS_KEY, payload(unsynced)); return; } catch (e) {
    /* Even the trimmed save failed: keep the warning visible in memory —
       the on-device copy of pending/outbox work is at risk. (Not saved
       via saveState() again: that is what just failed.) */
    state.syncError = { message: 'On-device save failed: ' + (e && e.message ? String(e.message) : String(e || 'storage unavailable')), at: Date.now() };
  }
}
async function initApp() {
  if (typeof window !== 'undefined' && window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
    try { bioAvailable = !!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { bioAvailable = false; }
  }
  let stored = null;
  try { const raw = localStorage.getItem(LS_KEY); if (raw) stored = JSON.parse(raw); } catch (e) {}
  if (stored && Array.isArray(stored.fish)) {
    state = { fish: stored.fish, pending: stored.pending || [], outbox: stored.outbox || [], syncMode: stored.syncMode || 'wifi', dataSource: 'cache', syncError: stored.syncError || null, guestbook: stored.guestbook || [], guestbookPending: stored.guestbookPending || [], trash: stored.trash || [], visits: typeof stored.visits === 'number' ? stored.visits : null };
  } else {
    let mode = 'wifi';
    try { const v1 = JSON.parse(localStorage.getItem('ozbakAppV1') || 'null'); if (v1 && v1.syncMode) mode = v1.syncMode; } catch (e) {}
    state = { fish: [], pending: [], outbox: [], syncMode: mode, dataSource: 'bundled', syncError: null, guestbook: [], guestbookPending: [], trash: [], visits: null };
    try {
      const data = await (await fetch('data.json')).json();
      state.fish = seedFromData(data).fish;
    } catch (e) { /* no bundled data reachable: galleries stay empty until live works */ }
  }
  saveState();
  try { await refreshDataset(); saveState(); } catch (e) { /* offline: keep cache/bundled */ }
  render();
  countVisit();
  const m = location.hash.match(/fish=([^&]+)/);
  if (m) openPopup(decodeURIComponent(m[1]));
  restoreSession();
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', () => processOutbox(false));
}
const caught = (gallery) => state.fish.filter((f) => f.gallery === gallery && f.status === 'caught');
const missingAll = () => state.fish.filter((f) => f.gallery === 'missing' && f.status === 'missing');
const missingRtAll = () => state.fish.filter((f) => f.gallery === 'missing_rt' && f.status === 'missing');
const missingTmpAll = () => state.fish.filter((f) => f.gallery === 'missing_tmp' && f.status === 'missing');
const missingVAll = () => state.fish.filter((f) => f.gallery === 'missing_v' && f.status === 'missing');
/* The unified Missing gallery: QC quests + road-trip species + temporary
   Tmp fiches (outside the Qc/Rt counters). */
const missingUnified = () => missingAll().concat(missingRtAll()).concat(missingVAll()).concat(missingTmpAll());
/* Saltwater: 166 SW fiches + 27 Qc/Rt mirrors. A mirror is the SAME
   single freshwater fiche (carrying sw_regions) shown in both
   galleries — never a second object, so no false duplicate in Santé,
   one priority star, one transfer, once in global search (Missing FW). */
const missingSwAll = () => state.fish.filter((f) => f.gallery === 'missing_sw' && f.status === 'missing');
const isMirror = (f) => f.status === 'missing' && f.gallery !== 'missing_sw' && (f.sw_regions || []).length > 0;
const mirrorsAll = () => missingUnified().filter(isMirror);
const missingSaltwater = () => missingSwAll().concat(mirrorsAll());
const saltRegions = (f) => (f.gallery === 'missing_sw' ? (f.regions || []) : (f.sw_regions || []));
/* Presence zones are DERIVED from saltwater regions (multi-zone); the
   code never changes — Gulf Stream orphans stay SWd, present SWc+SWd. */
const SW_REGION_ZONE = { 'Québec': 'SWa', 'Maine': 'SWb', 'New York': 'SWc', 'New Jersey': 'SWc', 'Pennsylvanie': 'SWc', 'Virginie': 'SWc', 'Caroline du Nord': 'SWd', 'Floride': 'SWd' };
const SW_ZONES = ['SWa', 'SWb', 'SWc', 'SWd'];
const SW_ZONE_LABEL = {
  en: { SWa: 'St. Lawrence', SWb: 'New England / Gulf of Maine', SWc: 'Mid-Atlantic', SWd: 'Southeastern United States' },
  fr: { SWa: 'Saint-Laurent', SWb: 'Nouvelle-Angleterre / golfe du Maine', SWc: 'Médio-Atlantique', SWd: 'Sud-Est des États-Unis' }
};
const zoneLabel = (z) => z + ' — ' + ((SW_ZONE_LABEL[lang] || SW_ZONE_LABEL.en)[z] || z);
const presenceZones = (f) => SW_ZONES.filter((z) => saltRegions(f).some((r) => SW_REGION_ZONE[r] === z));
const SW_REGION_ORDER = ['Québec', 'Maine', 'New York', 'New Jersey', 'Pennsylvanie', 'Virginie', 'Caroline du Nord', 'Floride'];
function tableForGallery(gallery) {
  return gallery === 'missing_rt' ? 'missing_rt' : gallery === 'missing_v' ? 'missing_v' : gallery === 'missing_tmp' ? 'missing_tmp' : gallery === 'missing_sw' ? 'missing_sw' : 'missing_species';
}
/* Legacy priority list of a fiche, by CODE: Qc → Québec, Rt/V →
   Voyages, SW → Saltwater. The Saltwater top 5 itself is the separate
   prioritySw star, so Rt/Qc mirrors (and Rt 79, not a mirror) can be
   Saltwater priorities without disturbing Québec/Voyages. */
const priorityListOf = (f) => { const tier = codeTier(f); return tier === 'Qc' ? 'qc' : (tier === 'Rt' || tier === 'V') ? 'voy' : /^SW/.test(tier) ? 'sw' : null; };
/* Code badge for a missing fish: « Qc 8 » (blue) or « Rt 97 » (green) —
   one species = one code, decided 3 Dec 2026. */
const codeTier = (f) => {
  const swm = String(f.quest || '').match(/^SW([a-d])\s*\d/i);
  if (swm) return 'SW' + swm[1].toLowerCase();
  const m = String(f.quest || '').match(/^(Tmp|Qc|Rt|V)\s*\d/i);
  if (m) return m[1].toLowerCase() === 'tmp' ? 'Tmp' : m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return f.gallery === 'missing_sw' ? (f.zone || 'SWa') : f.gallery === 'missing_rt' ? 'Rt' : f.gallery === 'missing_tmp' ? 'Tmp' : f.gallery === 'missing_v' ? 'V' : 'Qc';
};
const codeBadge = (f) => codeTier(f) + ' ' + String(f.quest || '').replace(/^(SW[a-d]|Tmp|Qc|Rt|V)\s*/i, '');
/* Default Missing Saltwater order: SWa → SWb → SWc → SWd, then Qc
   mirrors, then Rt mirrors; number inside each group. */
const codeOrderKey = (f) => {
  const tier = codeTier(f);
  const rank = { SWa: 0, SWb: 1, SWc: 2, SWd: 3, Qc: 4, Rt: 5, V: 6, Tmp: 7 }[tier];
  const n = parseInt(String(f.quest || '').replace(/^(SW[a-d]|Tmp|Qc|Rt|V)\s*/i, ''), 10);
  return (rank == null ? 8 : rank) * 100000 + (isNaN(n) ? 9999 : n);
};
/* Searchable code of a fiche: "Rt 15" / "Qc 39" / "X4" for quests,
   "#51" for a catch — matched space- and #-insensitively. */
const codeOf = (f) => (f.status === 'missing' ? codeBadge(f) : ('#' + (f.num || '')));
/* Unique to one region (◆ in the checklist space): a quest present in a
   single one of the 11 regions. Admin-only marker in the app. */
/* Unique = present in a single region OF THE PAGE OF ORIGIN: freshwater
   regions on Missing Freshwater, saltwater regions on Missing
   Saltwater (a mirror can be unique on one page and not the other). */
const isUniqueRegion = (f, gallery) => f.status === 'missing' && f.gallery !== 'missing_tmp' &&
  ((gallery === 'missing_sw' ? saltRegions(f) : (f.regions || [])).length === 1);
const uniqMark = (f, gallery) => (adminUnlocked && isUniqueRegion(f, gallery) ? ' <span class="uniq-mark">◆</span>' : '');
const codeBadgeCls = (f) => (/^SW/.test(codeTier(f)) ? 'sw' : codeTier(f).toLowerCase());

/* ---------------- rendering ---------------- */
function setActiveNav() {
  document.querySelectorAll('.mainnav a').forEach((a) => {
    const n = a.getAttribute('data-nav');
    const active = (route.name === 'home' && n === 'home') || (route.name === 'gallery' && n === route.gallery) || (route.name === 'admin' && n === 'admin');
    a.classList.toggle('active', !!active);
  });
  /* Missing dropdown (nav): label carries the active page, submenu
     items carry the dynamic counters. */
  const btn = document.getElementById('missingNavBtn');
  if (btn && state) {
    const onFw = route.name === 'gallery' && route.gallery === 'missing';
    const onSw = route.name === 'gallery' && route.gallery === 'missing_sw';
    btn.textContent = t('nav_missing') + (onFw ? ' · ' + t('fw_label') : onSw ? ' · ' + t('sw_label') : '') + ' ▾';
    btn.classList.toggle('active', onFw || onSw);
    const fwItem = document.getElementById('missingNavFw');
    const swItem = document.getElementById('missingNavSw');
    if (fwItem) fwItem.textContent = t('nav_missing_fw') + ' (' + missingUnified().length + ')';
    if (swItem) swItem.textContent = t('nav_missing_sw') + ' (' + missingSaltwater().length + ')';
  }
  $('#langToggle').textContent = lang === 'en' ? 'FR' : 'EN';
}
/* Missing dropdowns (home pill + top nav): tap/click toggles, desktop
   hover opens via CSS, outside tap / Échap closes. */
function wireDrop(drop) {
  if (!drop || drop._wired) return;
  drop._wired = true;
  const btn = drop.querySelector('.drop-btn');
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const was = drop.classList.contains('open');
    document.querySelectorAll('.drop.open').forEach((d) => { d.classList.remove('open'); const b = d.querySelector('.drop-btn'); if (b) b.setAttribute('aria-expanded', 'false'); });
    if (!was) { drop.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); }
  });
  drop.querySelectorAll('.drop-menu a').forEach((a) => a.addEventListener('click', () => {
    drop.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
  }));
}
function closeDrops() {
  document.querySelectorAll('.drop.open').forEach((d) => { d.classList.remove('open'); const b = d.querySelector('.drop-btn'); if (b) b.setAttribute('aria-expanded', 'false'); });
}
function applyStaticI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.getAttribute('data-i18n')); });
  document.documentElement.lang = lang;
}
function updateAdminBadge() {
  const b = document.getElementById('adminBadge');
  if (!b) return;
  const n = state ? (state.pending.length + state.fish.filter((f) => f.status === 'pending').length + (state.guestbookPending || []).length + state.outbox.length) : 0;
  const due = n === 0 && state && backupDue();
  b.hidden = n === 0 && !due;
  b.textContent = n > 0 ? String(n) : (due ? '•' : '');
}
/* ----- backup freshness: a red dot on the Admin tab when a backup is due
   (new species synced since the last backup, or 30+ days without one) ----- */
function backupDue() {
  if (!state || !state.lastBackup) return true;
  const caughtNow = state.fish.filter((x) => x.status === 'caught').length;
  if (caughtNow > (state.backupCount || 0)) return true;
  return (Date.now() - state.lastBackup) > 30 * 864e5;
}
function backupInfoHTML() {
  let s;
  if (!state.lastBackup) s = t('bk_never');
  else {
    const days = Math.floor((Date.now() - state.lastBackup) / 864e5);
    s = days <= 0 ? t('bk_today') : t('bk_days').replace('{d}', String(days));
  }
  return esc(s) + (backupDue() ? ' · <strong style="color:#c62828">' + esc(t('bk_due')) + '</strong>' : '');
}
function render() {
  stopCarousels();
  applyStaticI18n(); setActiveNav(); updateAdminBadge();
  const v = $('#view');
  if (route.name === 'home') { v.innerHTML = homeHTML(); v.querySelectorAll('[data-fish]').forEach((el) => el.addEventListener('click', () => openPopup(el.getAttribute('data-fish')))); initCarousels(v); wireGlobalSearch(v); v.querySelectorAll('.drop').forEach(wireDrop); }
  else if (route.name === 'gallery') { v.innerHTML = galleryHTML(route.gallery); wireGallery(route.gallery); }
  else if (route.name === 'guestbook') { v.innerHTML = guestbookHTML(); const gf = $('#gbForm'); if (gf) gf.addEventListener('submit', submitGuestbook); }
  else if (route.name === 'stats') { v.innerHTML = statsPageHTML(); }
  else if (route.name === 'trophies') { v.innerHTML = trophiesHTML(); }
  else if (route.name === 'admin') { v.innerHTML = adminHTML(); wireAdmin(); }
  window.scrollTo(0, 0);
}
function go(r) { route = r; render(); $('#mainnav').classList.remove('open'); }

/* ----- home ----- */
function statBox(title, groups, kind) {
  const total = groups.reduce((s, g) => s + g.n, 0) || 1;
  const rows = groups.map((g) => {
    const pct = Math.round((g.n / total) * 1000) / 10;
    const inner = '<div class="lbl"><span>' + esc(g.label) + '</span><b>' + g.n + ' — ' + pct + '%</b></div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>';
    return kind ? '<button type="button" class="stat-row stat-link" data-stat-kind="' + kind + '" data-stat-value="' + esc(g.value || g.label) + '">' + inner + '</button>'
      : '<div class="stat-row">' + inner + '</div>';
  }).join('');
  return '<div class="stat-box"><h3>' + esc(title) + '</h3>' + rows + '</div>';
}
/* Month names for the Records box (best month, biggest day). */
const MONTHS_FULL = { en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], fr: ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'] };
const MONTHS_SHORT = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'] };
const fmtDay = (iso) => { const p = (iso || '').split('-'); return p.length === 3 ? (+p[2]) + ' ' + MONTHS_SHORT[lang][+p[1] - 1] + ' ' + p[0] : (iso || ''); };
/* Records box on the Stats page: biggest day, best month (all years
   combined), longest run of consecutive years with a catch, and number
   of distinct fishing outings (distinct capture dates). All computed
   live from the caught fish. The best year is not repeated here: the
   "By year" box above already shows it first. */
function recordsHTML() {
  const all = state.fish.filter((f) => f.status === 'caught' && f.date);
  if (!all.length) return '';
  const byDay = {};
  const byMonth = {};
  const years = new Set();
  all.forEach((f) => {
    byDay[f.date] = (byDay[f.date] || 0) + 1;
    byMonth[+f.date.slice(5, 7)] = (byMonth[+f.date.slice(5, 7)] || 0) + 1;
    years.add(+f.date.slice(0, 4));
  });
  const bestDay = Object.entries(byDay).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const bestMonth = Object.entries(byMonth).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const ys = [...years].sort((a, b) => a - b);
  let streak = 1, cur = 1, streakEnd = ys[0];
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] === ys[i - 1] + 1) { cur++; if (cur > streak) { streak = cur; streakEnd = ys[i]; } }
    else cur = 1;
  }
  const streakStart = streakEnd - streak + 1;
  const row = (label, val) => '<div class="stat-row"><div class="lbl"><span>' + esc(label) + '</span><b>' + esc(val) + '</b></div></div>';
  return '<div class="stat-box"><h3>' + esc(t('stat_records')) + '</h3>' +
    row(t('rec_best_day'), bestDay[1] + ' ' + t('species') + ' — ' + fmtDay(bestDay[0])) +
    row(t('rec_best_month'), MONTHS_FULL[lang][+bestMonth[0] - 1] + ' — ' + bestMonth[1] + ' ' + t('species')) +
    row(t('rec_streak'), streak + ' (' + streakStart + '–' + streakEnd + ')') +
    row(t('rec_outings'), String(Object.keys(byDay).length)) + '</div>';
}
function statsHTML() {
  const all = state.fish.filter((f) => f.status === 'caught');
  const group = (keyFn, valFn) => {
    const m = new Map();
    all.forEach((f) => { const k = keyFn(f); if (k) { const e = m.get(k) || { label: k, n: 0, value: valFn ? valFn(f) : k }; e.n++; m.set(k, e); } });
    return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  };
  return '<div class="stats-grid">' +
    statBox(t('stat_year'), group((f) => (f.date || '').slice(0, 4)), 'year') +
    statBox(t('stat_place'), group((f) => placeLabel(f), (f) => (f.country || '') + '|' + (f.place || '')), 'place') +
    statBox(t('stat_water'), group((f) => (f.category === 'Freshwater' || f.category === 'Saltwater') ? f.category : ''), 'type') +
    statBox(t('stat_family'), group((f) => f.family), 'family') + '</div>';
}
/* Cumulative curve (total caught species, year by year) + the dedicated
   stats page. The curve is pure SVG, computed live from capture dates. */
function cumulativeCurveHTML() {
  const all = state.fish.filter((f) => f.status === 'caught' && f.date);
  const years = [...new Set(all.map((f) => f.date.slice(0, 4)))].sort();
  if (years.length < 2) return '';
  const cum = [];
  let n = 0;
  years.forEach((y) => { n += all.filter((f) => f.date.slice(0, 4) === y).length; cum.push({ y, n }); });
  const max = cum[cum.length - 1].n;
  const Wd = 620, Ht = 260, PL = 44, PR = 16, PT = 28, PB = 32;
  const x = (i) => PL + (i * (Wd - PL - PR)) / Math.max(1, cum.length - 1);
  const yv = (v) => PT + (1 - v / max) * (Ht - PT - PB);
  const pts = cum.map((p, i) => x(i).toFixed(1) + ',' + yv(p.n).toFixed(1)).join(' ');
  const dots = cum.map((p, i) => '<circle cx="' + x(i).toFixed(1) + '" cy="' + yv(p.n).toFixed(1) + '" r="5" fill="#004393" stroke="#fff" stroke-width="2"/>' +
    '<text x="' + x(i).toFixed(1) + '" y="' + (yv(p.n) - 12).toFixed(1) + '" text-anchor="middle" class="curve-val">' + p.n + '</text>' +
    '<text x="' + x(i).toFixed(1) + '" y="' + (Ht - 8) + '" text-anchor="middle" class="curve-year">' + p.y + '</text>').join('');
  return '<div class="stat-box curve-box"><h3>' + esc(t('stat_curve')) + '</h3>' +
    '<svg class="curve" viewBox="0 0 ' + Wd + ' ' + Ht + '" role="img" aria-label="' + esc(t('stat_curve')) + '">' +
    '<polyline points="' + pts + '" fill="none" stroke="#004393" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>' + dots + '</svg></div>';
}
function goalBarHTML(label, count, target) {
  const pct = target > 0 ? Math.min(100, Math.round((count / target) * 1000) / 10) : 0;
  return '<div class="stat-box"><h3>' + esc(label) + '</h3>' +
    '<div class="stat-row"><div class="lbl"><span>' + count + ' / ' + target + '</span><b>' + pct + '%</b></div>' +
    '<div class="bar"><i style="width:' + pct + '%"></i></div></div></div>';
}
function statsPageHTML() {
  const tg = statTargets();
  return '<section class="section"><h2>' + esc(t('stats')) + '</h2>' +
    '<div class="stats-grid">' + goalBarHTML(t('stat_goal_lifelist'), caught('main').length, tg.lifelist) + goalBarHTML(t('stat_goal_qc'), qcCount(), tg.qcTarget) + '</div>' +
    cumulativeCurveHTML() + recordsHTML() + statsHTML() + '</section>';
}
/* ----- trophies (page dédiée) ----- */
/* Prototype v24 validé par Ozbak le 7 déc. 2026, section par section.
   Les trophées se calculent tout seuls depuis state.fish — rien à saisir,
   rien à entretenir. Règles validées :
   - Jalons : 10/25/50/75/100 espèces (le #N donne le poisson), 4 saisons.
   - Premières fois : variante / sous-espèce / hybride / endémique /
     eau salée / requin / raie. La barbue RESTE pour la 1re prise
     (« c'est le début de l'aventure ») ; les paliers 10/25/50 sont des
     médailles qui évoluent (bronze, argent, or), puis coupe (75) et
     couronne (100).
   - Collections : une famille apparaît à partir de 5 espèces et se
     débloque à 10 ; jalons eau douce / eau salée 25/50/100 ; familles
     25/50/75 ; variantes et sous-espèces 5/10/15 ; hybrides 5/10/15.
     Les paliers ont les couleurs bronze / argent / or.
   - Québec : un trophée par famille des 117, mais seulement les familles
     complètes ou au moins à moitié complètes ; les autres apparaissent
     toutes seules quand elles atteignent la moitié. Le total par famille
     vient des 117 (prises + quêtes restantes) ; une prise ne compte que
     si son nom scientifique est dans les 117 (ex. le 2e Gadidae, la
     goberge, n'est pas un poisson du Québec).
   - Destinations : un trophée par lieu de capture (Québec, Vermont,
     Maine aujourd'hui) ; une nouvelle destination apparaît quand Ozbak
     y prend un poisson — jamais de destination verrouillée en avance.
   Les noms scientifiques des 117 viennent de la checklist Québec
   (Checklist roadtrip.xlsx, onglet « Checklist Québec »). */
const QC117 = new Set([
  'acipenser fulvescens',
  'acipenser oxyrinchus',
  'alosa aestivalis',
  'alosa pseudoharengus',
  'alosa sapidissima',
  'ambloplites rupestris',
  'ameiurus natalis',
  'ameiurus nebulosus',
  'amia ocellicauda',
  'ammocrypta pellucida',
  'anguilla rostrata',
  'apeltes quadracus',
  'aplodinotus grunniens',
  'carassius auratus',
  'carpiodes cyprinus',
  'catostomus catostomus',
  'catostomus commersonii',
  'chrosomus eos',
  'chrosomus neogaeus',
  'coregonus artedi',
  'coregonus clupeaformis',
  'cottus bairdii',
  'cottus cognatus',
  'cottus ricei',
  'couesius plumbeus',
  'ctenopharyngodon idella',
  'culaea inconstans',
  'cyprinella spiloptera',
  'cyprinus carpio',
  'cyprinus rubrofuscus',
  'dorosoma cepedianum',
  'esox americanus',
  'esox americanus ssp. vermiculatus',
  'esox lucius',
  'esox masquinongy',
  'esox niger',
  'etheostoma exile',
  'etheostoma flabellare',
  'etheostoma nigrum',
  'etheostoma olmstedi',
  'exoglossum maxillingua',
  'fundulus diaphanus',
  'fundulus heteroclitus',
  'gasterosteus aculeatus',
  'gasterosteus wheatlandi',
  'hiodon alosoides',
  'hiodon tergisus',
  'hudsonius hudsonius',
  'hybognathus hankinsoni',
  'hybognathus regius',
  'ictalurus punctatus',
  'labidesthes sicculus',
  'lepisosteus osseus',
  'lepomis cyanellus',
  'lepomis gibbosus',
  'lepomis macrochirus',
  'lepomis peltastes',
  'lota lota',
  'luxilus cornutus',
  'margariscus nachtriebi',
  'microgadus tomcod',
  'micropterus dolomieu',
  'micropterus nigricans',
  'miniellus anogenus',
  'miniellus heterodon',
  'miniellus stramineus',
  'morone americana',
  'morone chrysops',
  'morone saxatilis',
  'moxostoma anisurum',
  'moxostoma carinatum',
  'moxostoma hubbsi',
  'moxostoma macrolepidotum',
  'moxostoma valenciennesi',
  'myoxocephalus quadricornis',
  'myoxocephalus thompsonii',
  'neogobius melanostomus',
  'notemigonus crysoleucas',
  'notropis atherinoides',
  'notropis bifrenatus',
  'notropis heterolepis',
  'notropis rubellus',
  'noturus flavus',
  'noturus gyrinus',
  'noturus insignis',
  'oncorhynchus clarkii',
  'oncorhynchus gorbuscha',
  'oncorhynchus kisutch',
  'oncorhynchus mykiss',
  'oncorhynchus nerka',
  'oncorhynchus tshawytscha',
  'osmerus mordax',
  'paranotropis volucellus',
  'perca flavescens',
  'percina caprodes',
  'percina copelandi',
  'percopsis omiscomaycus',
  'pimephales notatus',
  'pimephales promelas',
  'pomoxis nigromaculatus',
  'prosopium cylindraceum',
  'proterorhinus semilunaris',
  'pungitius pungitius',
  'rhinichthys atratulus',
  'rhinichthys cataractae',
  'salmo salar',
  'salmo trutta',
  'salvelinus alpinus',
  'salvelinus fontinalis',
  'salvelinus namaycush',
  'sander canadensis',
  'sander vitreus',
  'scardinius erythrophthalmus',
  'semotilus atromaculatus',
  'semotilus corporalis',
  'tinca tinca',
  'umbra limi',
]);
const SHARK_FAMILIES = new Set(['Carcharhinidae', 'Lamnidae', 'Sphyrnidae', 'Triakidae', 'Squalidae', 'Etmopteridae', 'Scyliorhinidae', 'Alopiidae', 'Cetorhinidae', 'Rhincodontidae', 'Orectolobidae', 'Heterodontidae', 'Ginglymostomatidae', 'Hexanchidae', 'Squatinidae']);
const RAY_FAMILIES = new Set(['Rajidae', 'Dasyatidae', 'Myliobatidae', 'Rhinopteridae', 'Mobulidae', 'Gymnuridae', 'Urolophidae', 'Narcinidae', 'Torpedinidae', 'Rhinobatidae', 'Pristidae', 'Arhynchobatidae']);
/* Les 2 variants connus (décision d'Ozbak, 7 déc. 2026) : ce ne sont pas
   de vraies sous-espèces, même si la carpe miroir porte « ssp. carpio »
   dans son nom scientifique. Une vraie sous-espèce a un nom trinomial. */
const KNOWN_VARIANTS = new Set(['carassius auratus', 'cyprinus carpio ssp. carpio']);
const QC_FAM_ICON = { Anguillidae: 'eel-gold.png', Clupeidae: 'herring-gold.png', Alosidae: 'herring-gold.png', Gadidae: 'cod-gold.png', Umbridae: 'minnow-gold.png', Acipenseridae: 'sturgeon-gold.png', Cyprinidae: 'carp-gold.png', Leuciscidae: 'minnow-gold.png', Tincidae: 'carp-gold.png', Fundulidae: 'minnow-gold.png', Gobiidae: 'goby-gold.png', Hiodontidae: 'herring-gold.png', Moronidae: 'bass-gold.png', Esocidae: 'pike-gold.png', Centrarchidae: 'sunfish-gold.png' };
const FAM_ICON = { Cyprinidae: 'carp-gold.png', Leuciscidae: 'minnow-gold.png', Tincidae: 'carp-gold.png', Centrarchidae: 'sunfish-gold.png' };
const CONTOUR_BY_PLACE = { 'Québec': 'contour-quebec.png', 'Vermont': 'contour-vermont.png', 'Maine': 'contour-maine.png' };
const trL = (en, fr) => lang === 'fr' ? fr : en;
const isTrueSubspecies = (f) => designationOf(f) === 'subspecies';
/* Le test par nom découpe en mots : « Bar rayé » n'est pas une raie
   (le mot « rayé » n'est pas « raie »), et « stingray » compte. */
const nameTokens = (f) => ((f.name_en || '') + ' ' + (f.name_fr || '')).toLowerCase().split(/[^a-zà-ÿ]+/);
const isShark = (f) => SHARK_FAMILIES.has(f.family) || nameTokens(f).includes('shark') || nameTokens(f).includes('requin');
const isRay = (f) => RAY_FAMILIES.has(f.family) || ['ray', 'raie', 'skate', 'stingray'].some((w) => nameTokens(f).includes(w));
const isEndemicFish = (f) => !!f.endemic || isKnownEndemic(f.scientific);
const earliestByDate = (arr) => arr.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''))[0] || null;
function computeTrophies() {
  const main = caught('main');
  const subs = caught('subspecies');
  const hybs = caught('hybrids');
  const allCaught = state.fish.filter((f) => f.status === 'caught');
  const mainCount = main.length;
  const byNum = (n) => main.find((f) => f.num === n) || null;
  const fw = main.filter((f) => f.water === 'Freshwater').length;
  const sw = main.filter((f) => f.water === 'Saltwater').length;
  const famSet = new Set(main.map((f) => f.family).filter(Boolean));
  const famCount = (fam) => main.filter((f) => f.family === fam).length;
  const speciesWord = trL('species', 'espèces');
  const milestoneDesc = (f) => '<b>#' + f.num + ' ' + esc(primaryName(f)) + '</b> — ' + fmtDay(f.date) + (f.place ? ', ' + esc(f.place) : '');
  /* --- Jalons --- */
  const jalons = [];
  const first = byNum(1);
  if (first) jalons.push({ title: trL('First catch', 'Première prise'), desc: milestoneDesc(first), img: 'catfish-gold.png', unlocked: true });
  const medalByN = { 10: 'medal-bronze.png', 25: 'medal-silver.png', 50: 'medal-gold.png', 75: 'trophy-gold.png', 100: 'crown-gold.png' };
  [10, 25, 50, 75, 100].forEach((n) => {
    const f = byNum(n);
    jalons.push({
      title: trL(n + ' species', n + ' espèces'),
      desc: f ? milestoneDesc(f) : '<b>' + mainCount + ' / ' + n + '</b> ' + speciesWord,
      img: medalByN[n], unlocked: !!f
    });
  });
  const seasons = new Set();
  main.forEach((f) => {
    const m = +(f.date || '').slice(5, 7);
    if (m === 12 || m === 1 || m === 2) seasons.add('winter');
    else if (m >= 3 && m <= 5) seasons.add('spring');
    else if (m >= 6 && m <= 8) seasons.add('summer');
    else if (m >= 9 && m <= 11) seasons.add('autumn');
  });
  jalons.push({ title: trL('4 seasons', '4 saisons'), desc: trL('One catch in each season', 'Une prise dans chaque saison'), img: 'seasons-gold.png', unlocked: seasons.size === 4 });
  /* --- Premières fois --- */
  const firsts = [];
  const firstVariant = earliestByDate(subs);
  firsts.push({
    title: trL('First variant', 'Première variante'),
    desc: firstVariant ? '<b>' + esc(primaryName(firstVariant)) + '</b> — ' + fmtDay(firstVariant.date) : trL('Unlocks when you catch your first variant', 'Se débloque à la capture de la première variante'),
    img: 'twofish-gold.png', unlocked: !!firstVariant
  });
  const firstSub = earliestByDate(subs.filter(isTrueSubspecies));
  firsts.push({
    title: trL('First subspecies', 'Première sous-espèce'),
    desc: firstSub ? '<b>' + esc(primaryName(firstSub)) + '</b> — ' + fmtDay(firstSub.date) : trL('Unlocks when you catch your first subspecies', 'Se débloque à la capture de la première sous-espèce'),
    img: 'singlefish-gold.png', unlocked: !!firstSub
  });
  const firstHyb = earliestByDate(hybs);
  firsts.push({
    title: trL('First hybrid', 'Premier hybride'),
    desc: firstHyb ? '<b>' + esc(primaryName(firstHyb)) + '</b> — ' + fmtDay(firstHyb.date) : trL('Unlocks when you catch your first hybrid', 'Se débloque à la capture du premier hybride'),
    img: 'fishplus-gold.png', unlocked: !!firstHyb
  });
  const firstEnd = earliestByDate(allCaught.filter(isEndemicFish));
  firsts.push({
    title: trL('First endemic', 'Premier endémique'),
    desc: firstEnd ? '<b>' + esc(primaryName(firstEnd)) + '</b> — ' + fmtDay(firstEnd.date) : trL('Unlocks when you catch your first endemic', 'Se débloque à la capture du premier endémique'),
    img: 'star-gold.png', unlocked: !!firstEnd
  });
  const firstSalt = earliestByDate(main.filter((f) => f.water === 'Saltwater'));
  firsts.push({
    title: trL('First saltwater', 'Première eau salée'),
    desc: firstSalt ? '<b>#' + firstSalt.num + ' ' + esc(primaryName(firstSalt)) + '</b> — ' + fmtDay(firstSalt.date) : trL('Unlocks when you catch your first saltwater species', 'Se débloque à la capture de la première espèce d’eau salée'),
    img: 'wave-gold.png', unlocked: !!firstSalt
  });
  const firstShark = earliestByDate(allCaught.filter(isShark));
  firsts.push({
    title: trL('First shark', 'Premier requin'),
    desc: firstShark ? '<b>#' + firstShark.num + ' ' + esc(primaryName(firstShark)) + '</b> — ' + fmtDay(firstShark.date) : trL('Unlocks when you catch your first shark', 'Se débloque à la capture du premier requin'),
    img: 'shark-gold.png', unlocked: !!firstShark
  });
  const firstRay = earliestByDate(allCaught.filter(isRay));
  firsts.push({
    title: trL('First ray', 'Première raie'),
    desc: firstRay ? '<b>#' + firstRay.num + ' ' + esc(primaryName(firstRay)) + '</b> — ' + fmtDay(firstRay.date) : trL('Unlocks when you catch your first ray', 'Se débloque à la capture de la première raie'),
    img: 'ray-gold.png', unlocked: !!firstRay
  });
  /* --- Collections --- */
  const collections = [];
  [...famSet].filter((fam) => famCount(fam) >= 5)
    .sort((a, b) => famCount(b) - famCount(a) || a.localeCompare(b))
    .forEach((fam) => {
      const n = famCount(fam);
      collections.push({
        title: trL(fam + ' family', 'Famille ' + fam),
        desc: n >= 10 ? '<b>' + n + ' ' + speciesWord + '</b>' : '<b>' + n + ' / 10</b> ' + speciesWord,
        img: FAM_ICON[fam] || 'singlefish-gold.png', unlocked: n >= 10
      });
    });
  const tier = ['bronze', 'silver', 'gold'];
  const ladder = (titleFn, count, rungs, iconBase, unit, suffix) => {
    rungs.forEach((n, i) => {
      collections.push({
        title: titleFn(n),
        desc: count >= n ? '<b>' + count + ' ' + unit + '</b>' + suffix : '<b>' + count + ' / ' + n + '</b> ' + unit + suffix,
        img: iconBase + '-' + tier[i] + '.png', unlocked: count >= n
      });
    });
  };
  ladder((n) => trL(n + ' freshwater species', n + ' espèces d’eau douce'), fw, [25, 50, 100], 'droplet', speciesWord, trL(' caught in freshwater', ' pêchées en eau douce'));
  ladder((n) => trL(n + ' saltwater species', n + ' espèces d’eau salée'), sw, [25, 50, 100], 'wave', speciesWord, trL(' caught in saltwater', ' pêchées en eau salée'));
  ladder((n) => trL(n + ' families', n + ' familles'), famSet.size, [25, 50, 75], 'threefish', trL('different families', 'familles'), trL('', ' différentes'));
  ladder((n) => trL(n + ' variants and subspecies', n + ' variantes et sous-espèces'), subs.length, [5, 10, 15], 'twofish', trL('variants and subspecies', 'variantes et sous-espèces'), '');
  ladder((n) => trL(n + ' hybrids', n + ' hybrides'), hybs.length, [5, 10, 15], 'fishplus', trL('hybrids', 'hybrides'), '');
  /* --- Québec --- */
  const quebec = [];
  quebec.push({
    title: trL('50th of Québec', '50e du Québec'),
    desc: qcCount() + ' / ' + statTargets().qcTarget + ' ' + trL('Québec freshwater fish', 'poissons d’eau douce du Québec'),
    img: 'fleurlis-gold.png', unlocked: qcCount() >= 50
  });
  const famMap = {};
  missingAll().forEach((f) => {
    const e = (famMap[f.family] = famMap[f.family] || { total: 0, caught: 0, missing: [] });
    e.total++; e.missing.push(f);
  });
  main.filter((f) => QC117.has(norm(f.scientific))).forEach((f) => {
    const e = (famMap[f.family] = famMap[f.family] || { total: 0, caught: 0, missing: [] });
    e.total++; e.caught++;
  });
  Object.keys(famMap)
    .filter((fam) => { const e = famMap[fam]; return e.caught === e.total || (e.total > 0 && e.caught / e.total >= 0.5); })
    .sort((a, b) => {
      const ea = famMap[a], eb = famMap[b];
      const ca = ea.caught === ea.total, cb = eb.caught === eb.total;
      if (ca !== cb) return ca ? -1 : 1;
      return a.localeCompare(b);
    })
    .forEach((fam) => {
      const e = famMap[fam];
      const complete = e.caught === e.total;
      let desc;
      if (complete && e.total === 1) {
        const f = main.find((x) => x.family === fam && QC117.has(norm(x.scientific)));
        desc = '<b>1 / 1</b> — ' + esc(primaryName(f)) + ' (#' + f.num + ')';
      } else if (complete) {
        desc = '<b>' + e.total + ' / ' + e.total + '</b> — ' + trL('complete', 'complète');
      } else {
        const names = e.missing.map((m) => esc(primaryName(m)) + ' (Qc ' + m.quest + ')').join(trL(' and ', ' et '));
        desc = '<b>' + e.caught + ' / ' + e.total + '</b> — ' + (e.missing.length === 1 ? trL('missing ', 'manque ') : trL('missing ', 'manquent ')) + names;
      }
      quebec.push({
        title: fam + (complete ? ' — ' + trL('complete', 'complète') : ''),
        desc, img: QC_FAM_ICON[fam] || 'singlefish-gold.png', unlocked: complete
      });
    });
  /* --- Destinations --- */
  const byPlace = {};
  allCaught.filter((f) => f.place).forEach((f) => {
    const p = f.place;
    if (!byPlace[p] || (f.date || '') < (byPlace[p].date || '')) byPlace[p] = f;
  });
  const dests = Object.keys(byPlace)
    .sort((a, b) => (byPlace[a].date || '').localeCompare(byPlace[b].date || ''))
    .map((p) => ({
      title: p,
      desc: trL('First catch: ', 'Première prise : ') + fmtDay(byPlace[p].date),
      img: CONTOUR_BY_PLACE[p] || 'mappin-gold.png', unlocked: true
    }));
  /* --- External trophies: won in outside programs (Master Angler
     style), only unlocked ones shown, counted in the total. --- */
  const external = [
    { title: 'Channel Catfish', desc: '28 October 2023', img: 'mepps-catfish.png', unlocked: true, extra: t('tr_minimum') + ' : 10 lb' },
    { title: 'Smallmouth Bass', desc: '26 May 2024', img: 'mepps-bass.png', unlocked: true, extra: t('tr_minimum') + ' : 2 lb' },
    { title: 'Yellow Perch', desc: '1 June 2024', img: 'mepps-perch.png', unlocked: true, extra: t('tr_minimum') + ' : 1 lb' }
  ];
  const sections = [
    { title: t('tr_jalons'), cards: jalons },
    { title: t('tr_firsts'), cards: firsts },
    { title: t('tr_collections'), cards: collections },
    { title: t('tr_quebec'), cards: quebec },
    { title: t('tr_dest'), cards: dests },
    { title: t('tr_external'), cards: external }
  ];
  const total = sections.reduce((s, x) => s + x.cards.length, 0);
  const unlocked = sections.reduce((s, x) => s + x.cards.filter((c) => c.unlocked).length, 0);
  return { total, unlocked, sections };
}
function trCardHTML(c) {
  const tag = c.unlocked
    ? '<span class="tr-tag ok">' + esc(t('tr_unlocked')) + '</span>'
    : '<span class="tr-tag no">' + esc(t('tr_locked')) + '</span>';
  const vis = '<div class="tr-sil"><img src="trophies/' + c.img + '?v=' + APP_VERSION + '" alt=""></div>';
  const star = '<div class="tr-star">' + (c.unlocked ? '★' : '☆') + '</div>';
  return '<div class="tr-card' + (c.unlocked ? '' : ' locked') + '">' + star +
    '<div class="tr-txt"><h3>' + esc(c.title) + '</h3><p>' + c.desc + '</p>' + tag + (c.extra ? ' <span class="tr-extra">' + esc(c.extra) + '</span>' : '') + '</div>' + vis + '</div>';
}
let trSort = 'default';
function trophiesHTML() {
  const tr = computeTrophies();
  const pct = tr.total ? Math.round((tr.unlocked / tr.total) * 100) : 0;
  const sec = (s) => { const cards = trSort === 'default' ? s.cards : [...s.cards].sort((a, b) => (trSort === 'unlocked' ? (b.unlocked - a.unlocked) : (a.unlocked - b.unlocked))); return '<h2>' + esc(s.title) + ' <span>' + s.cards.length + ' ' + esc(t('tr_trophies_word')) + '</span></h2>' + cards.map(trCardHTML).join(''); };
  return '<section class="section"><div class="tr-page">' +
    '<h1>★ ' + esc(t('tr_title')) + ' ★</h1>' +
    '<p class="tr-sub">OZBAK · Lifelist</p>' +
    '<div class="tr-progress"><b>' + tr.unlocked + ' / ' + tr.total + '</b> ' + esc(t('tr_unlocked_word')) + '</div>' +
    '<div class="tr-bar"><i style="width:' + pct + '%"></i></div>' + '<div class="tr-sort">' + ['default','unlocked','locked'].map((k) => '<button class="tr-sort-btn' + (trSort === k ? ' on' : '') + '" data-trsort="' + k + '">' + esc(t('tr_sort_' + k)) + '</button>').join('') + '</div>' +
    tr.sections.map(sec).join('') +
    '</div></section>';
}

/* ----- home carousels: slow continuous loop, manual drag, tap = fiche ----- */
let carouselCleanups = [];
function stopCarousels() { carouselCleanups.forEach((fn) => { try { fn(); } catch (e) {} }); carouselCleanups = []; }
function carCardHTML(f) {
  const badge = f.status === 'missing' ? codeBadge(f) : ('#' + f.num);
  const sub = f.status === 'missing' ? f.scientific : (f.date || '');
  return '<button class="car-card" data-fish="' + f.id + '"><span class="car-ph">' + photoHTML(f) + '<span class="badge' + (f.status === 'missing' ? ' ' + codeBadgeCls(f) : '') + '">' + badge + '</span></span>' +
    '<span class="car-body"><span class="primary">' + esc(primaryName(f)) + '</span><span class="car-sub">' + esc(sub || '') + '</span></span></button>';
}
function carouselHTML(cardsHtml) {
  const set = '<div class="car-set">' + cardsHtml + '</div>';
  return '<div class="carousel"><div class="car-track">' + set + set + set + '</div></div>';
}
/* Transform-driven strip (v2): the track is moved directly, so the loop is
   truly endless, the drag works the same with mouse and touch, and the
   auto-scroll always resumes 3 s after the pointer is released. The v1
   native-scroll version hit the container's end after 2-3 loops, never
   resumed after touch (pointercancel), and could not be mouse-dragged. */
function initCarousels(root) {
  stopCarousels();
  root.querySelectorAll('.carousel').forEach((el) => {
    const track = el.querySelector('.car-track'); if (!track) return;
    const set = track.querySelector('.car-set'); if (!set) return;
    const copyW = set.offsetWidth; if (!copyW) return;
    let off = -copyW, raf = 0, last = 0, dragging = false, resumeAt = 0, startX = 0, startOff = 0, moved = false;
    const apply = () => { track.style.transform = 'translateX(' + off + 'px)'; };
    const norm = () => { off = -((((-off) % copyW) + copyW) % copyW); };
    apply();
    const step = (ts) => {
      raf = requestAnimationFrame(step);
      if (!last) last = ts;
      const dt = Math.min(64, ts - last); last = ts;
      if (dragging || document.hidden) return;
      if (resumeAt && ts < resumeAt) return;
      off += 0.024 * dt; /* ~24 px/s, content drifts left -> right */
      if (off >= 0) off -= copyW;
      apply();
    };
    raf = requestAnimationFrame(step);
    el.addEventListener('pointerdown', (e) => {
      dragging = true; moved = false; startX = e.clientX; startOff = off;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 8) moved = true;
      off = startOff + dx; norm(); apply();
    });
    const end = () => { if (dragging) { dragging = false; resumeAt = performance.now() + 3000; } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    carouselCleanups.push(() => cancelAnimationFrame(raf));
  });
}
/* ----- priority quests: the owner's star toggle (admin, option B) ----- */
function togglePriority(f) {
  if (!['missing', 'missing_rt', 'missing_v', 'missing_sw'].includes(f.gallery)) return; // priorities are missing quests
  const val = !f.priority;
  /* Max 5 PER LIST, by code: Qc → Québec, Rt/V → Voyages, SW →
     Saltwater. One star per species: a mirror's star lives in its
     Qc/Rt list even when toggled from the Saltwater page. */
  const list = priorityListOf(f);
  if (val && state.fish.filter((x) => x.status === 'missing' && x.priority && priorityListOf(x) === list).length >= 5) { alert(t('prio_full')); return; }
  f.priority = val;
  state.outbox.push({ kind: 'priority', dbId: f.dbId, value: val, gallery: f.gallery });
  saveState(); updateAdminBadge(); processOutbox(false);
  closePopup(); render();
}
const isSaltwaterPriority = (f) => !!(f.prioritySw || (f.gallery === 'missing_sw' && f.priority));
function togglePrioritySw(f) {
  if (!['missing', 'missing_rt', 'missing_v', 'missing_sw'].includes(f.gallery)) return;
  const val = !isSaltwaterPriority(f);
  const current = state.fish.filter((x) => x.status === 'missing' && isSaltwaterPriority(x));
  if (val && current.length >= 5) { alert(t('prio_full')); return; } // Saltwater cap 5, same as Québec/Voyages
  const order = val ? current.reduce((m, x) => Math.max(m, x.prioritySwOrder || 0), 0) + 1 : null;
  f.prioritySw = val; f.prioritySwOrder = order;
  if (f.gallery === 'missing_sw') f.priority = false; // one Saltwater star, stored in is_priority_sw
  state.outbox.push({ kind: 'prioritySw', dbId: f.dbId, value: val, order, gallery: f.gallery });
  saveState(); updateAdminBadge(); processOutbox(false);
  closePopup(); render();
}

function wireGlobalSearch(root){
 const inp=root.querySelector('#globalQ'), box=root.querySelector('#globalResults'); if(!inp||!box) return;
 inp.addEventListener('input',()=>{
  const q=norm(inp.value.trim()); if(q.length<2){box.innerHTML='';return;}
  const qc=q.replace(/[\s#]/g,'');
  let approx=false;
  const codeHit=(f)=>{const c=norm(codeOf(f)).replace(/[\s#]/g,'');return qc===c||(/^sw[a-d]?\d*$/.test(qc)&&c.startsWith(qc));};
  const swCodeOnly=/^sw[a-d]?\d*$/.test(qc);
  let all=state.fish.filter(f=> swCodeOnly?codeHit(f):(norm(f.name_en).includes(q)||norm(f.name_fr).includes(q)||norm(f.scientific).includes(q)||norm(f.local||'').includes(q)||codeHit(f)||(f.num!=null&&qc===String(f.num))));
  if(!all.length && q.length>=5){
   const ed1=(a,b)=>{if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,d=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;}else{if(++d>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{if(a[i+1]===b[j]&&a[i]===b[j+1]){i+=2;j+=2;}else{i++;j++;}}}}return d+(a.length-i)+(b.length-j)<=1;};
   all=state.fish.filter(f=>[f.name_en,f.name_fr,f.scientific,f.local||''].some(n=>norm(n).split(/[^a-z0-9]+/).some(w=>w.length>=5&&ed1(q,w))));
   approx=all.length>0;
  }
  const rank=(f)=>f.status==='missing'?3:({main:0,subspecies:1,hybrids:2}[f.gallery]??0);
  const starts=(f)=>[f.name_en,f.name_fr,f.scientific,f.local||''].some(n=>norm(n).startsWith(q))?0:1;
  all.sort((a,b)=>rank(a)-rank(b)||starts(a)-starts(b));
  const galBadge=(f)=>{const m={main:['Main','#004393'],subspecies:['Subspecies','#096E80'],hybrids:['Hybrids','#5E35B1']};const b=f.status==='missing'?(f.gallery==='missing_sw'?['Missing SW','#0e9594']:['Missing FW','#666']):(m[f.gallery]||m.main);return '<span class="gs-badge" style="background:'+b[1]+'">'+b[0]+'</span>';};
  const galOf=(f)=>f.status==='missing'?(f.gallery==='missing_sw'?'missing_sw':'missing_fw'):f.gallery;
  let gsFilter='all';
  const draw=()=>{
   const filtered=gsFilter==='all'?all:all.filter(f=>galOf(f)===gsFilter);
   const hits=filtered.slice(0,12);
   const chips=all.length?'<div class="gs-chips">'+[['all',lang==='fr'?'Tout':'All'],['main','Main'],['subspecies','Subspecies'],['hybrids','Hybrids'],['missing_fw','Missing FW'],['missing_sw','Missing SW']].filter(c=>c[0]==='all'||all.some(f=>galOf(f)===c[0])).map(c=>'<button type="button" class="gs-chip'+(gsFilter===c[0]?' on':'')+'" data-gsf="'+c[0]+'">'+c[1]+'</button>').join('')+'</div>':'';
   box.innerHTML=chips+(hits.length?('<div class="gs-count">'+(filtered.length>12?('12 / '+filtered.length+' — '+(lang==='fr'?'précise ta recherche':'refine your search')):((approx?(lang==='fr'?'Résultats approximatifs · ':'Approximate results · '):'')+filtered.length+' '+(lang==='fr'?(filtered.length>1?'résultats':'résultat'):(filtered.length>1?'results':'result'))))+'</div>')+hits.map(f=>{const hl=(txt)=>{const raw=inp.value.trim();const i=norm(txt).indexOf(q);if(i<0||!raw)return esc(txt);return esc(txt.slice(0,i))+'<mark>'+esc(txt.slice(i,i+raw.length))+'</mark>'+esc(txt.slice(i+raw.length));};return '<button type="button" class="gs-hit" data-gs="'+esc(f.id)+'">'+galBadge(f)+' <b>'+esc(f.status==='missing'?codeOf(f):'#'+f.num)+'</b> '+hl(primaryName(f))+' <i>'+hl(f.scientific)+'</i></button>';}).join(''):'<div class="gs-none">'+esc(t('no_results'))+'</div>');
   box.querySelectorAll('[data-gsf]').forEach(el=>el.addEventListener('click',()=>{gsFilter=el.getAttribute('data-gsf');draw();}));
   box.querySelectorAll('[data-gs]').forEach(el=>el.addEventListener('click',()=>{popupNavIds=hits.map(f=>f.id);openPopup(el.getAttribute('data-gs'));}));
  };
  draw();
 });
}

function regionsLegendHTML(clickable) {
  const counts = {};
  caught('main').forEach((f) => { if (f.place) counts[f.place] = (counts[f.place] || 0) + 1; });
  const rows = [['Québec','#35b6e9'],['Vermont','#00c2a8'],['Maine','#c9f2ff']];
  return '<span class="regions-legend">' + rows.map(([name,color]) => clickable ? '<button type="button" data-region="' + name + '"><i style="background:' + color + '"></i>' + name + ' · ' + (counts[name] || 0) + '</button>' : '<span><i style="background:' + color + '"></i>' + name + ' · ' + (counts[name] || 0) + '</span>').join('') + '</span>';
}
function homeHTML() {
  const cM = caught('main').length, cS = caught('subspecies').length, cH = caught('hybrids').length, cFw = missingUnified().length, cSw = missingSaltwater().length, cQ = cFw + cSw;
  const latest = state.fish.filter((f) => f.status === 'caught').slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || ((b.num || 0) - (a.num || 0))).slice(0, 5);
  const priosQc = missingAll().filter((f) => f.priority)
    .sort((a, b) => (parseInt(a.quest, 10) || 999) - (parseInt(b.quest, 10) || 999));
  /* Road-trip priorities, sorted by Rt code number (the quest field holds
     the code number as text, e.g. '5'; tolerate a 'Rt 5' shape too). */
  const rtNum = (f) => { const n = parseInt(String(f.quest || '').replace(/^Rt\s*/i, ''), 10); return isNaN(n) ? 999 : n; };
  const priosVoy = missingRtAll().concat(missingVAll()).filter((f) => f.priority)
    .sort((a, b) => rtNum(a) - rtNum(b));
  const priosSw = missingUnified().concat(missingSwAll()).filter(isSaltwaterPriority)
    .sort((a, b) => ((a.prioritySwOrder || 999) - (b.prioritySwOrder || 999)) || (codeOrderKey(a) - codeOrderKey(b)));
  return '<section class="hero"><img class="logo" src="ozbak-logo.png" alt="Ozbak logo">' +
    '<h1>' + esc(t('hero_title')) + '</h1><p>' + esc(t('hero_intro')) + '</p>' +
    '<div class="global-search"><input type="search" id="globalQ" placeholder="🔎 ' + esc(t('search_ph')) + '" autocomplete="off"><div id="globalResults"></div></div>' +
    '<div class="pills">' +
    '<a class="pill" href="#" data-go="main">' + cM + ' Main species</a>' +
    '<a class="pill" href="#" data-go="subspecies">' + cS + ' Subspecies and variants</a>' +
    '<a class="pill" href="#" data-go="hybrids">' + cH + ' Hybrids</a>' +
    '<span class="drop pill-drop"><button type="button" class="pill secondary drop-btn" aria-haspopup="true" aria-expanded="false">' + cQ + ' ' + esc(t('nav_missing')) + ' ▾</button>' +
    '<span class="drop-menu">' +
    '<a href="#" data-go="missing">' + esc(t('nav_missing_fw')) + ' (' + cFw + ')</a>' +
    '<a href="#" data-go="missing_sw">' + esc(t('nav_missing_sw')) + ' (' + cSw + ')</a>' +
    '</span></span></div>' +
    '<div class="socials"><span style="align-self:center;font-weight:700;color:var(--blue)">' + esc(t('follow')) + ' :</span>' +
    '<a href="https://www.youtube.com/@Ozbak-fishing" target="_blank" rel="noopener">YouTube</a><a href="https://www.instagram.com/ozbak.fishing/" target="_blank" rel="noopener">Instagram</a><a href="https://www.facebook.com/profile.php?id=61596772891004" target="_blank" rel="noopener">Facebook</a><a href="https://www.inaturalist.org/people/6703182" target="_blank" rel="noopener">iNaturalist</a></div>' +
    '<div class="regions-block"><h2>' + esc(t('regions_title')) + '</h2><button type="button" class="regions-btn" data-regions aria-label="' + esc(t('regions_title')) + '"><img src="regions-map.svg" alt="' + esc(t('regions_title')) + '">' + regionsLegendHTML() + '</button><p class="regions-hint">' + esc(t('regions_hint')) + '</p></div></section>' +
    '<section class="section"><h2>' + esc(t('what_title')) + '</h2><p class="lead">' + esc(t('what_text')) + '</p></section>' +
    '<section class="section"><h2>' + esc(t('latest_title')) + '</h2>' +
    carouselHTML(latest.map((f) => carCardHTML(f)).join('')) + '</section>' +
    (priosQc.length ? '<section class="section"><h2>' + esc(t('prio_title_qc')) + '</h2>' +
      carouselHTML(priosQc.map((f) => carCardHTML(f)).join('')) + '</section>' : '') +
    (priosVoy.length ? '<section class="section"><h2>' + esc(t('prio_title_voy')) + '</h2>' +
      carouselHTML(priosVoy.map((f) => carCardHTML(f)).join('')) + '</section>' : '') +
    (priosSw.length ? '<section class="section"><h2>' + esc(t('prio_title_sw')) + '</h2>' +
      carouselHTML(priosSw.map((f) => carCardHTML(f)).join('')) + '</section>' : '') +
    '<section class="section qr-section"><div class="qr-block"><button type="button" class="qr-btn" data-qr aria-label="QR code — https://ozbak-fishing.github.io/"><img src="qr-site.svg" alt="QR code — https://ozbak-fishing.github.io/"></button><p class="qr-caption">' + esc(t('qr_caption')) + '</p><p class="qr-url">https://ozbak-fishing.github.io/</p></div></section>' +
    '<section class="section stats-teaser"><a class="btn" href="#" data-go="stats">📊 ' + esc(t('stats_short')) + '</a> <a class="btn" href="#" data-go="trophies">🏆 ' + esc(t('tr_title')) + '</a> <a class="btn" href="#" data-go="guestbook">📖 ' + esc(t('gb_title')) + '</a></section>';
}

/* ----- guestbook (public form + approved messages) ----- */
function guestbookHTML() {
  const items = state.guestbook || [];
  const list = items.length
    ? items.map((g) => '<div class="gb-msg"><div class="gb-meta"><b>' + esc(g.name || t('gb_anon')) + '</b>' + (g.created_at ? ' · ' + esc(g.created_at.slice(0, 10)) : '') + (g.contact ? ' · ' + esc(g.contact) : '') + '</div><p>' + esc(g.message) + '</p></div>').join('')
    : '<p class="small">' + esc(t('gb_empty')) + '</p>';
  return '<section class="section"><h2>📖 ' + esc(t('gb_title')) + '</h2><p class="lead">' + esc(t('gb_intro')) + '</p>' +
    '<form id="gbForm"><label>' + esc(t('gb_name')) + '</label><input id="gbName" maxlength="80">' +
    '<label>' + esc(t('gb_message')) + ' *</label><textarea id="gbMessage" required maxlength="1000"></textarea>' +
    '<label>' + esc(t('gb_contact')) + '</label><input id="gbContact" maxlength="120" placeholder="Instagram / Facebook">' +
    '<div style="margin-top:10px"><button class="btn" type="submit">' + esc(t('gb_send')) + '</button></div>' +
    '<div id="gbMsg" style="margin-top:8px"></div></form>' +
    '<div style="margin-top:16px">' + list + '</div></section>';
}
async function submitGuestbook(e) {
  e.preventDefault();
  const msg = ($('#gbMessage') || {}).value || '';
  const box = $('#gbMsg');
  if (!msg.trim()) { if (box) box.innerHTML = '<div class="warn">' + esc(t('gb_msg_required')) + '</div>'; return; }
  const btn = e.target.querySelector('button[type=submit]');
  if (btn) btn.disabled = true;
  try {
    /* Anonymous insert: the policy only accepts rows with approved=false,
       which the column default provides — never send approved ourselves. */
    const r = await fetchT(SB_URL + '/rest/v1/guestbook', { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ name: ($('#gbName').value || '').trim() || null, message: msg.trim(), contact: ($('#gbContact').value || '').trim() || null }) }, 12000);
    if (!r.ok) throw new Error('guestbook ' + r.status);
    if (box) box.innerHTML = '<div class="ok">' + esc(t('gb_sent')) + '</div>';
    e.target.reset();
  } catch (err) {
    if (box) box.innerHTML = '<div class="warn">' + esc(t('gb_error')) + '</div>';
  }
  if (btn) btn.disabled = false;
}

/* ----- gallery ----- */
const GAL_TITLE = { main: 'nav_main', subspecies: 'nav_sub', hybrids: 'nav_hyb', missing: 'nav_missing_fw', missing_sw: 'nav_missing_sw' };
const GAL_DESC = { main: 'gal_main_d', subspecies: 'gal_sub_d', hybrids: 'gal_hyb_d', missing: 'gal_missing_d', missing_sw: 'gal_missing_sw_d' };
/* The 11 regions of the road-trip checklist (French labels, used by the
   region filter on the unified Missing page and by the regions data). */
const REGIONS = ['Québec', 'Ontario', 'New Jersey', 'Maine', 'Vermont', 'New York', 'Pennsylvanie', 'Connecticut', 'Massachusetts', 'New Hampshire', 'Rhode Island', 'Virginie-Occidentale', 'Virginie', 'Kentucky', 'Caroline du Nord'];
/* Pays de chaque région : une fiche peut avoir plusieurs pays, comme elle a
   plusieurs régions (Québec/Ontario -> Canada, les 9 États -> Usa). Une future
   région de voyage (Travel) devra ajouter son pays ici. */
const REGION_COUNTRY = { 'Québec': 'Canada', 'Ontario': 'Canada', 'New Jersey': 'Usa', 'New York': 'Usa', 'Pennsylvanie': 'Usa', 'Connecticut': 'Usa', 'Massachusetts': 'Usa', 'Rhode Island': 'Usa', 'Maine': 'Usa', 'Vermont': 'Usa', 'New Hampshire': 'Usa', 'Virginie-Occidentale': 'Usa', 'Virginie': 'Usa', 'Kentucky': 'Usa', 'Caroline du Nord': 'Usa', 'Floride': 'Usa' };
const countriesFor = (regions) => [...new Set((regions || []).map((r) => REGION_COUNTRY[r]).filter(Boolean))];
const countryLabel = (f) => (f.countries && f.countries.length ? f.countries : [f.country]).filter(Boolean).join(', ');
let galFilters = { q: '', family: '', type: '', code: '', country: '', place: '', year: '', region: '', zone: '', endemic: false, unique: false, sort: 'number', dir: 'desc' };
function galleryItems(gallery) {
  if (gallery === 'missing') return missingUnified();
  if (gallery === 'missing_sw') return missingSaltwater();
  /* Unconfirmed catches sit in their gallery too (badged), ahead of the
     confirmed ones — they never count in the counters or the stats. */
  return caught(gallery).concat(state.fish.filter((f) => f.gallery === gallery && f.status === 'pending'));
}
function galleryHTML(gallery) {
  const items = galleryItems(gallery);
  const fams = [...new Set(items.map((f) => f.family).filter(Boolean))].sort();
  const types = gallery === 'subspecies' ? ['Variant', 'Subspecies'] : [...new Set(items.map((f) => f.category).filter(Boolean))].sort();
  const countries = [...new Set(items.flatMap((f) => f.countries || [f.country]).filter(Boolean))].sort();
  const places = [...new Set(items.filter((f) => !galFilters.country || f.country === galFilters.country).map((f) => f.place).filter(Boolean))].sort();
  /* Regions follow the selected Country on the Missing page, like Places
     do elsewhere: only that country's regions (all 11 when no country
     is selected — Québec/Ontario for Canada, the 9 states for Usa). */
  const isMiss = gallery === 'missing' || gallery === 'missing_sw';
  const isSw = gallery === 'missing_sw';
  const regions = isSw
    ? SW_REGION_ORDER.filter((r) => (!galFilters.zone || SW_REGION_ZONE[r] === galFilters.zone) && items.some((f) => saltRegions(f).includes(r)))
    : REGIONS.filter((r) => !galFilters.country || REGION_COUNTRY[r] === galFilters.country);
  const swCodeOpts = SW_ZONES.map((z) => [z, zoneLabel(z), items.filter((f) => codeTier(f) === z).length])
    .concat([['Qc', 'Qc — Québec', items.filter((f) => codeTier(f) === 'Qc').length],
             ['Rt', 'Rt — Road trip', items.filter((f) => codeTier(f) === 'Rt').length]]);
  const swZoneOpts = SW_ZONES.map((z) => [z, zoneLabel(z), items.filter((f) => presenceZones(f).includes(z)).length]);
  const years = [...new Set(items.map((f) => (f.date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  const opt = (vals, allLabel) => '<option value="">' + esc(allLabel) + '</option>' + vals.map((v) => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
  const optC = (vals, allLabel, countFn) => '<option value="">' + esc(allLabel) + '</option>' + vals.map((v) => '<option value="' + esc(v) + '">' + esc(v) + ' (' + countFn(v) + ')</option>').join('');
  return '<div class="gal-head"><h1>' + esc(t(GAL_TITLE[gallery])) + '</h1><p>' + esc(t(GAL_DESC[gallery])) + '</p>' +
    (gallery === 'missing' ? '<p>' + [['Qc', missingAll().length, ''], ['Rt', missingRtAll().length, 'rt'], ['V', missingVAll().length, 'v'], ['Tmp', missingTmpAll().length, 'tmp']].filter(([, n]) => n > 0).map(([c, n, cls]) => '<button type="button" class="count chip ' + cls + (galFilters.code === c ? ' on' : '') + '" data-chip-code="' + c + '">' + n + ' ' + c + '</button>').join(' ') + '</p><p class="small">' + esc(t('code_legend')) + '</p>' : '') +
    (gallery === 'subspecies' ? '<p>' + [['Subspecies', items.filter((f) => designationOf(f) === 'subspecies').length], ['Variant', items.filter((f) => designationOf(f) === 'variant').length]].map(([c, n]) => '<button type="button" class="count chip desig' + (galFilters.type === c ? ' on' : '') + '" data-chip-type="' + c + '">' + n + ' ' + (lang === 'fr' ? (c === 'Subspecies' ? 'Sous-espèces' : 'Variants') : (c === 'Variant' ? 'Variants' : 'Subspecies')) + '</button>').join(' ') + '</p>' : '') +
    (isSw ? '<p>' + swCodeOpts.map(([c, , n]) => '<button type="button" class="count chip ' + (c === 'Qc' ? '' : c === 'Rt' ? 'rt' : 'sw') + (galFilters.code === c ? ' on' : '') + '" data-chip-code="' + c + '">' + n + ' ' + c + '</button>').join(' ') + '</p><p class="small">' + esc(t('code_legend_sw')) + '</p>' : '') + '</div>' +
    (isMiss && adminUnlocked ? '<div class="ok">' + esc(t('missing_admin_note')) + '</div>' : '') +
    '<div class="toolbar"><input type="search" id="gq" placeholder="' + esc(t('search_ph')) + '" value="' + esc(galFilters.q) + '">' +
    "<div class=\"row\"><select id=\"gfam\">" + '<option value="">' + esc(t('all_families')) + '</option>' + fams.map((v) => '<option value="' + esc(v) + '">' + esc(v) + ' (' + items.filter((f) => f.family === v).length + ')</option>').join('') + '</select>' +
    (isSw ? '<select id="gcode">' + '<option value="">' + esc(t('all_codes')) + '</option>' + swCodeOpts.map(([c, label, n]) => '<option value="' + c + '">' + esc(label) + ' (' + n + ')</option>').join('') + '</select>'
      : gallery === 'missing' ? '<select id="gcode">' + '<option value="">' + esc(t('all_codes')) + '</option>' + [['Qc', missingAll().length], ['Rt', missingRtAll().length], ['V', missingVAll().length], ['Tmp', missingTmpAll().length]].map(([c, n]) => '<option value="' + c + '">' + c + ' (' + n + ')</option>').join('') + '</select>'
      : "<select id=\"gtype\">" + '<option value="">' + esc(t('all_types')) + '</option>' + types.map((v) => '<option value="' + esc(v) + '">' + esc(v) + ' (' + items.filter((f) => f.category === v).length + ')</option>').join('') + '</select>') +
    (isSw ? '<select id="gzone">' + '<option value="">' + esc(t('all_zones')) + '</option>' + swZoneOpts.map(([z, label, n]) => '<option value="' + z + '">' + esc(label) + ' (' + n + ')</option>').join('') + '</select>'
      : '<select id="gcountry">' + optC(countries, t('all_countries'), (v) => items.filter((f) => (f.countries || [f.country]).includes(v)).length) + '</select>') +
    (isMiss ? '' : '<select id="gplace">' + optC(places, t('all_places'), (v) => items.filter((f) => f.place === v).length) + '</select>') +
    (isMiss ? '<select id="gregion">' + optC(regions, t('all_regions'), (v) => items.filter((f) => (isSw ? saltRegions(f) : (f.regions || [])).includes(v)).length) + '</select>' : '') +
    (isMiss ? '<label class="chk"><input type="checkbox" id="gendemic"' + (galFilters.endemic ? ' checked' : '') + '> ' + esc(t('endemic_only')) + '</label>' : '') +
    (isMiss && adminUnlocked ? '<label class="chk"><input type="checkbox" id="gunique"' + (galFilters.unique ? ' checked' : '') + '> ' + esc(t('unique_only')) + '</label>' : '') +
    (isMiss ? '' : '<select id="gyear">' + optC(years, t('all_years'), (v) => items.filter((f) => (f.date || '').slice(0, 4) === v).length) + '</select>') +
    '<select id="gsort"><option value="number">' + esc(t('sort_number')) + '</option><option value="name">' + esc(t('sort_name')) + '</option><option value="family">' + esc(t('sort_family')) + '</option></select>' +
    '<button id="gdir" type="button"></button></div>' +
    '<div class="meta"><span class="count" id="gcount"></span><button id="greset" type="button" class="reset-btn">' + esc(t('reset_filters')) + '</button>' +
    '<span class="viewtoggle"><button id="vgrid" class="' + (viewMode === 'grid' ? 'on' : '') + '">▦ ' + esc(t('grid')) + '</button>' +
    '<button id="vlist" class="' + (viewMode === 'list' ? 'on' : '') + '">☰ ' + esc(t('list')) + '</button></span></div></div>' +
    '<div id="gresults"></div>';
}
/* Places available in a gallery, limited to one country when one is
   selected (all distinct places when no country is selected). */
function placeOptionsFor(gallery, country) {
  return [...new Set(galleryItems(gallery).filter((f) => !country || f.country === country).map((f) => f.place).filter(Boolean))].sort();
}
/* ---------- Full backup: one ZIP holding every fish/quest record plus
   every photo file (STORE method, no compression library needed — the
   photos are JPEGs, already compressed). The Supabase free project has
   no automatic backups, so this file IS the owner's safety net: the
   JSON restores the data, the folders restore the images. ---------- */
const CRC_TABLE = (() => { const tb = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); tb[n] = c >>> 0; } return tb; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files) {
  const enc = new TextEncoder(); const chunks = []; const central = []; let offset = 0;
  files.forEach((f) => {
    const name = enc.encode(f.name); const crc = crc32(f.data); const size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  });
  const cdStart = offset; let cdSize = 0; central.forEach((c) => { cdSize += c.length; });
  const eo = new DataView(new ArrayBuffer(22));
  eo.setUint32(0, 0x06054b50, true); eo.setUint16(8, files.length, true); eo.setUint16(10, files.length, true);
  eo.setUint32(12, cdSize, true); eo.setUint32(16, cdStart, true);
  return new Blob(chunks.concat(central, [new Uint8Array(eo.buffer)]), { type: 'application/zip' });
}
function zipFileName(url) { const p = String(url).split('/'); return p[p.length - 1] || 'photo.jpg'; }
async function doBackup(btn) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = t('backup_running');
  try {
    const files = [{ name: 'ozbak-data.json', data: new TextEncoder().encode(JSON.stringify({ exported_at: new Date().toISOString(), fish: state.fish, pending: state.pending }, null, 2)) }];
    const urls = new Map();
    state.fish.forEach((f) => { if (f.photo && f.photo.indexOf('http') === 0) urls.set(f.photo, ((String(f.gallery).startsWith('missing')) ? 'illustrations/' : 'photos/') + zipFileName(f.photo)); });
    for (const pair of urls) {
      try { const r = await fetch(pair[0]); if (r.ok) files.push({ name: pair[1], data: new Uint8Array(await r.arrayBuffer()) }); } catch (e) { /* unreachable photo: skipped, its URL stays in the JSON */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(makeZip(files)); a.download = 'ozbak-sauvegarde-' + todayLocalISO() + '.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    state.lastBackup = Date.now();
    state.backupCount = state.fish.filter((x) => x.status === 'caught').length;
    state.outbox.push({ kind: 'backupMark', at: state.lastBackup, count: state.backupCount });
    saveState(); updateAdminBadge(); processOutbox(false);
    const bi = document.getElementById('backupInfo'); if (bi) bi.innerHTML = backupInfoHTML();
  } finally { btn.disabled = false; btn.textContent = label; }
}

function filteredItems(gallery) {
  const q = norm(galFilters.q);
  /* Code search: "Rt 15", "rt15", "Qc 39", "X4", "15", "#51" match the
     fiche code exactly, spaces and # ignored; a bare number matches that
     number in any tier ("15" -> Qc 15 + Rt 15, not the 115s). */
  const qc = q.replace(/[\s#]/g, '');
  const broadTier = ['qc', 'rt', 'v', 'tmp'].includes(qc) ? qc : null;
  const codeMatch = (f) => {
    if (!qc) return false;
    if (broadTier) return f.status === 'missing' && codeTier(f).toLowerCase() === broadTier;
    const c = norm(codeOf(f)).replace(/[\s#]/g, '');
    /* SW codes search complete AND partial: swa44, swb, sw. */
    if (/^sw[a-d]?\d*$/.test(qc)) return c.startsWith(qc);
    return qc === c || qc === c.replace(/^(rt|qc|tmp|v|sw[a-d])/, '');
  };
  const isMiss = gallery === 'missing' || gallery === 'missing_sw';
  const isSw = gallery === 'missing_sw';
  let items = galleryItems(gallery).filter((f) => {
    if (broadTier ? !codeMatch(f) : (q && !(norm(f.name_en).includes(q) || norm(f.name_fr).includes(q) || norm(f.scientific).includes(q) || norm(f.local || '').includes(q) || codeMatch(f)))) return false;
    if (!isMiss && galFilters.year && (f.date || '').slice(0, 4) !== galFilters.year) return false;
    if (galFilters.family && f.family !== galFilters.family) return false;
    if (!isMiss && galFilters.type && f.category !== galFilters.type) return false;
    if (isMiss && galFilters.code && codeTier(f) !== galFilters.code) return false;
    if (isSw && galFilters.zone && !presenceZones(f).includes(galFilters.zone)) return false;
    if (!isSw && galFilters.country && !(f.countries || [f.country]).includes(galFilters.country)) return false;
    if (galFilters.place && f.place !== galFilters.place) return false;
    /* Region filter, Missing page only: a fiche appears under each of its
       regions (QC quests carry Québec + the road-trip regions where the
       species also occurs). */
    if (isMiss && galFilters.region && !(isSw ? saltRegions(f) : (f.regions || [])).includes(galFilters.region)) return false;
    /* Endemics checkbox, Missing page only (QC + road-trip quests):
       keeps only the endemic species (f.endemic or a known endemic by
       scientific name — the same test as the ★ on the cards). */
    if (isMiss && galFilters.endemic && !isEndemicFish(f)) return false;
    /* Uniques checkbox, Missing page + admin only (same gate as the ◆
       marker): keeps only quests present in exactly one region. The
       adminUnlocked test also neutralizes a leftover checked state if
       the admin signs out while the filter is on. */
    if (isMiss && adminUnlocked && galFilters.unique && !isUniqueRegion(f, gallery)) return false;
    return true;
  });
  const questNum = (f) => { const n = parseInt(f.quest, 10); return isNaN(n) ? 9999 : n; };
  const dirF = galFilters.dir === 'desc' ? -1 : 1;
  if (galFilters.sort === 'name') items.sort((a, b) => dirF * primaryName(a).localeCompare(primaryName(b)));
  else if (galFilters.sort === 'family') items.sort((a, b) => dirF * ((a.family || '').localeCompare(b.family || '') || primaryName(a).localeCompare(primaryName(b))));
  else items.sort((a, b) => dirF * (isSw ? codeOrderKey(a) - codeOrderKey(b) : gallery === 'missing' ? questNum(a) - questNum(b) || String(a.quest).localeCompare(String(b.quest)) : (a.num || 0) - (b.num || 0)));
  /* Missing (unified route 'missing', QC + road-trip quests): the owner's
     priority quests always sit on top of the gallery; the chosen sort
     still applies inside each group. */
  /* Priority pinning: Freshwater pins Québec/Voyages and Saltwater
     stars; Saltwater pins only its own top-5 star, so a mirror's
     Qc/Rt star alone does not break the default code order. */
  if (isMiss) { const pinned = (f) => isSw ? isSaltwaterPriority(f) : (f.priority || f.prioritySw); items = items.filter(pinned).concat(items.filter((f) => !pinned(f))); }
  /* Unconfirmed catches always sit on top of their gallery, whatever the
     sort — they are the ones waiting for an identification. */
  else items = items.filter((f) => f.status === 'pending').concat(items.filter((f) => f.status !== 'pending'));
  return items;
}
function photoHTML(f, cls) {
  if (f.photo) return '<img class="photo ' + (cls || '') + '" src="' + f.photo + '" alt="' + esc(primaryName(f)) + '">';
  return '<img class="photo mystery ' + (cls || '') + '" src="mystery-fish.png" alt="' + esc(primaryName(f)) + '">';
}
function cardHTML(f, gallery) {
  const isPending = f.status === 'pending';
  const badge = f.status === 'missing' ? codeBadge(f) : (isPending ? '?' : ('#' + f.num));
  const wlab = gallery === 'missing_sw' ? 'Saltwater' : f.gallery === 'subspecies' ? (f.water || 'Freshwater') : (f.category || '—');
  const placeTxt = gallery === 'missing_sw' ? countriesFor(saltRegions(f)).join(', ') : placeLabel(f);
  let h = '<div' + (f.status === 'missing' ? ' class="mcell"' : '') + '><button class="card' + (isPending ? ' unc' : '') + (f.status === 'missing' ? ' missing' : '') + '" data-fish="' + f.id + '"><span class="ph">' + photoHTML(f) +
    '<span class="badge' + (f.status === 'missing' ? ' ' + codeBadgeCls(f) : '') + '">' + badge + uniqMark(f, gallery) + '</span>'  + '<span class="sci">' + esc(f.scientific) + '</span>' +
    (isEndemicFish(f) ? '<span class="end-star">★</span>' : '') +
    (isPending ? '<span class="badge unc">' + esc(t('unconfirmed')) + '</span>' : '') +
    ((gallery === 'missing' || gallery === 'missing_sw') && (f.priority || f.prioritySw) ? '<span class="prio">' + esc(t('priority')) + '</span>' : '') + '</span>' +
    '<span class="body" style="display:flex;flex-direction:column;flex:1"><span class="primary" style="display:block">' + esc(primaryName(f)) + '</span>' +
    '<span class="secondary" style="display:block">' + esc(secondaryName(f)) + '</span>' +
    "<span class=\"foot\"><span class=\"water" + (wlab === 'Saltwater' ? ' salt' : '') + '\">' + esc(wlab) + '</span>' + (designationLabel(f) ? '<span class="water desig">' + esc(designationLabel(f)) + '</span>' : '') +
    '<span class="place">' + esc(placeTxt) + '</span></span></span></button>';
  if ((gallery === 'missing' || gallery === 'missing_sw') && adminUnlocked) h += '<button class="transfer-btn" data-transfer="' + f.id + '">' + esc(t('transfer')) + '</button>';
  return h + '</div>';
}
function rowHTML(f, gallery) {
  const isPending = f.status === 'pending';
  const badge = f.status === 'missing' ? codeBadge(f) : (isPending ? '?' : ('#' + f.num));
  const thumb = f.photo ? '<img class="thumb" src="' + f.photo + '" alt="">' : '<span class="thumb ph"><img src="mystery-fish.png" alt=""></span>';
  let h = '<div><button class="rowcard" data-fish="' + f.id + '">' + thumb +
    '<span class="mid"><span class="primary">' + esc(primaryName(f)) + '</span><br><span class="sci">' + esc(f.scientific) + '</span><br>' +
    '<span class="sub">' + esc([placeLabel(f), f.date, isPending ? t('unconfirmed') : ''].filter(Boolean).join(' • ')) + '</span></span>' +
    '<span class="right"><span class="num' + (f.status === 'missing' ? ' ' + codeBadgeCls(f) : '') + '">' + badge + uniqMark(f, gallery) + (isEndemicFish(f) ? ' <span class="end-star">★</span>' : '') + '</span><br><span class="fam">' + esc(f.family) + '</span></span></button>';
  if ((gallery === 'missing' || gallery === 'missing_sw') && adminUnlocked) h += '<button class="transfer-btn" data-transfer="' + f.id + '">' + esc(t('transfer')) + '</button>';
  return h + '</div>';
}
let popupNavIds = [];
function drawGalleryResults(gallery) {
  const items = filteredItems(gallery);
  popupNavIds = items.map((f) => f.id);
  $('#gcount').textContent = items.length + ' / ' + galleryItems(gallery).length + ' ' + t('species');
  const box = $('#gresults');
  if (!items.length) { box.innerHTML = '<div class="empty">' + esc(t('no_results')) + '</div>'; return; }
  box.innerHTML = viewMode === 'grid'
    ? '<div class="grid">' + items.map((f) => cardHTML(f, gallery)).join('') + '</div>'
    : '<div class="listview">' + items.map((f) => rowHTML(f, gallery)).join('') + '</div>';
  box.querySelectorAll('[data-fish]').forEach((el) => el.addEventListener('click', () => openPopup(el.getAttribute('data-fish'))));
  box.querySelectorAll('[data-transfer]').forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); startTransfer(el.getAttribute('data-transfer')); }));
}
function wireGallery(gallery) {
  if (window._lastGal !== gallery) { galFilters = { q: '', family: '', type: '', code: '', country: '', place: '', year: '', region: '', zone: '', endemic: false, unique: false, sort: 'number', dir: (gallery === 'missing' || gallery === 'missing_sw') ? 'asc' : 'desc' }; window._lastGal = gallery; }
  const syncChips = () => {
    document.querySelectorAll('[data-chip-code]').forEach((el) => el.classList.toggle('on', galFilters.code === el.getAttribute('data-chip-code')));
    document.querySelectorAll('[data-chip-type]').forEach((el) => el.classList.toggle('on', galFilters.type === el.getAttribute('data-chip-type')));
  };
  const on = () => { syncChips(); drawGalleryResults(gallery); };
  document.querySelectorAll('[data-chip-code]').forEach((el) => el.addEventListener('click', () => {
    const c = el.getAttribute('data-chip-code');
    galFilters.code = galFilters.code === c ? '' : c;
    if ($('#gcode')) $('#gcode').value = galFilters.code;
    on();
  }));
  document.querySelectorAll('[data-chip-type]').forEach((el) => el.addEventListener('click', () => {
    const c = el.getAttribute('data-chip-type');
    galFilters.type = galFilters.type === c ? '' : c;
    if ($('#gtype')) $('#gtype').value = galFilters.type;
    on();
  }));
  if (galFilters.family) $('#gfam').value = galFilters.family;
  if (galFilters.type && $('#gtype')) $('#gtype').value = galFilters.type;
  if (galFilters.code && $('#gcode')) $('#gcode').value = galFilters.code;
  if (galFilters.zone && $('#gzone')) $('#gzone').value = galFilters.zone;
  /* The Place list follows the selected Country: only that country's
     places (all places when no country is selected). A place that is no
     longer valid after a country change resets to "all". */
  const placeSel = $('#gplace');
  const refreshPlaces = () => {
    if (!placeSel) return; /* pas de filtre lieu sur la page Manquants (régions à la place) */
    const vals = placeOptionsFor(gallery, galFilters.country);
    if (galFilters.place && !vals.includes(galFilters.place)) galFilters.place = '';
    placeSel.innerHTML = '<option value="">' + esc(t('all_places')) + '</option>' + vals.map((v) => '<option value="' + esc(v) + '">' + esc(v) + ' (' + galleryItems(gallery).filter((f) => f.place === v).length + ')</option>').join('');
    placeSel.value = galFilters.place || '';
  };
  const regionSel = $('#gregion');
  /* The Region list follows the selected Country on the Missing page,
     like the Place list elsewhere: only that country's regions (all 11
     when no country is selected). A region that is no longer valid
     after a country change resets to "all". */
  const refreshRegions = () => {
    if (!regionSel) return; /* pas de filtre région hors des pages Manquants */
    const isSw = gallery === 'missing_sw';
    /* Saltwater: the Region list follows the selected Zone (presence);
       Freshwater: it follows the selected Country. */
    const vals = isSw
      ? SW_REGION_ORDER.filter((r) => (!galFilters.zone || SW_REGION_ZONE[r] === galFilters.zone) && galleryItems(gallery).some((f) => saltRegions(f).includes(r)))
      : REGIONS.filter((r) => !galFilters.country || REGION_COUNTRY[r] === galFilters.country);
    if (galFilters.region && !vals.includes(galFilters.region)) galFilters.region = '';
    regionSel.innerHTML = '<option value="">' + esc(t('all_regions')) + '</option>' + vals.map((v) => '<option value="' + esc(v) + '">' + esc(v) + ' (' + galleryItems(gallery).filter((f) => (isSw ? saltRegions(f) : (f.regions || [])).includes(v)).length + ')</option>').join('');
    regionSel.value = galFilters.region || '';
  };
  const countrySel = $('#gcountry');
  if (countrySel) countrySel.value = galFilters.country || '';
  const yearSel = $('#gyear');
  if (yearSel) { yearSel.value = galFilters.year || ''; yearSel.addEventListener('change', (e) => { galFilters.year = e.target.value; on(); }); }
  refreshPlaces();
  refreshRegions();
  $('#gsort').value = galFilters.sort;
  $('#gq').addEventListener('input', (e) => { galFilters.q = e.target.value; on(); });
  $('#gfam').addEventListener('change', (e) => { galFilters.family = e.target.value; on(); });
  if ($('#gtype')) $('#gtype').addEventListener('change', (e) => { galFilters.type = e.target.value; on(); });
  if ($('#gcode')) $('#gcode').addEventListener('change', (e) => { galFilters.code = e.target.value; on(); });
  if ($('#gzone')) $('#gzone').addEventListener('change', (e) => { galFilters.zone = e.target.value; refreshRegions(); on(); });
  if (countrySel) countrySel.addEventListener('change', (e) => { galFilters.country = e.target.value; refreshPlaces(); refreshRegions(); on(); });
  if (placeSel) placeSel.addEventListener('change', (e) => { galFilters.place = e.target.value; on(); });
  /* Endemics checkbox, Missing page only. The checkbox itself lives in
     the toolbar built by galleryHTML; toggling it re-filters. */
  const endChk = $('#gendemic');
  if (endChk) endChk.addEventListener('change', (e) => { galFilters.endemic = e.target.checked; on(); });
  const uniqChk = $('#gunique');
  if (uniqChk) uniqChk.addEventListener('change', (e) => { galFilters.unique = e.target.checked; on(); });
  /* Region filter, Missing page only (a fiche appears under each of its
     regions). The select only exists on that page. */
  if (regionSel) regionSel.addEventListener('change', (e) => { galFilters.region = e.target.value; on(); });
  $('#gsort').addEventListener('change', (e) => { galFilters.sort = e.target.value; on(); });
  const dirBtn = $('#gdir');
  const setDirLabel = () => { dirBtn.textContent = t(galFilters.dir === 'desc' ? 'dir_desc' : 'dir_asc'); };
  setDirLabel();
  dirBtn.addEventListener('click', () => { galFilters.dir = galFilters.dir === 'desc' ? 'asc' : 'desc'; setDirLabel(); on(); });
  $('#vgrid').addEventListener('click', () => { viewMode = 'grid'; localStorage.setItem(VIEW_KEY, 'grid'); render(); });
  $('#vlist').addEventListener('click', () => { viewMode = 'list'; localStorage.setItem(VIEW_KEY, 'list'); render(); });
  const resetBtn = $('#greset');
  if (resetBtn) resetBtn.addEventListener('click', () => { galFilters = { q: '', family: '', type: '', code: '', country: '', place: '', year: '', region: '', zone: '', endemic: false, unique: false, sort: 'number', dir: (gallery === 'missing' || gallery === 'missing_sw') ? 'asc' : 'desc' }; render(); });
  drawGalleryResults(gallery);
}

/* ----- detail popup ----- */
let popupCurrentId = null;
const INAT_TAXA = {"acantharchus pomotis": 93011, "acipenser oxyrinchus": 93187, "acipenser brevirostrum": 49823, "alosa aestivalis": 49225, "alosa pseudoharengus": 51362, "alosa chrysochloris": 56942, "alosa mediocris": 49224, "ameiurus natalis": 58657, "ameiurus catus": 93844, "ameiurus melas": 82278, "amia ocellicauda": 1439817, "ammocrypta pellucida": 93852, "anchoa mitchilli": 94070, "apeltes quadracus": 48400, "aphredoderus sayanus": 94272, "aplodinotus grunniens": 49749, "brevoortia tyrannus": 51363, "campostoma anomalum": 96631, "caranx hippos": 47230, "carpiodes cyprinus": 96819, "carpiodes carpio": 96818, "carpiodes velifer": 96820, "catostomus catostomus": 96858, "catostomus commersonii": 81556, "catostomus utawana": 96875, "channa argus": 128487, "chrosomus eos": 97764, "chrosomus neogaeus": 187234, "chrosomus erythrogaster": 97765, "clinostomus elongatus": 97985, "clinostomus funduloides": 97986, "coregonus artedi": 98438, "coregonus clupeaformis": 98445, "coregonus hoyi": 98456, "coregonus kiyi": 98459, "coregonus nigripinnis": 98470, "coregonus nipigon": 217591, "coregonus reighardi": 98480, "coregonus zenithicus": 98491, "cottus bairdii": 47636, "cottus cognatus": 98563, "cottus ricei": 98588, "cottus caeruleomentum": 98560, "cottus girardi": 98568, "cottus immaculatus": 217664, "couesius plumbeus": 98595, "ctenopharyngodon idella": 128500, "cycleptus elongatus": 98830, "cyprinella analostana": 98891, "cyprinodon variegatus": 98945, "cyprinus rubrofuscus": 187316, "dorosoma cepedianum": 99544, "enneacanthus chaetodon": 99991, "enneacanthus gloriosus": 99992, "enneacanthus obesus": 99993, "ericymba buccata": 219446, "erimystax dissimilis": 100356, "erimystax x-punctatus": 219464, "erimyzon oblongus": 100359, "erimyzon sucetta": 58660, "esox americanus": 100428, "etheostoma exile": 58631, "etheostoma flabellare": 100476, "etheostoma nigrum": 58630, "etheostoma olmstedi": 100515, "etheostoma blennioides": 100447, "etheostoma caeruleum": 58633, "etheostoma fusiforme": 100482, "etheostoma microperca": 100506, "etheostoma variatum": 100559, "etheostoma zonale": 100564, "exoglossum maxillingua": 100831, "exoglossum laurae": 100830, "fundulus heteroclitus": 1647731, "fundulus luciae": 101063, "fundulus majalis": 1647735, "fundulus notatus": 1647740, "gambusia affinis": 59115, "gambusia holbrooki": 101204, "gasterosteus aculeatus": 48403, "gasterosteus wheatlandi": 48398, "gymnocephalus cernua": 101887, "hiodon alosoides": 49228, "hybognathus hankinsoni": 102978, "hybognathus regius": 102982, "hybopsis amblops": 102983, "hypentelium nigricans": 58659, "hypophthalmichthys molitrix": 128274, "hypophthalmichthys nobilis": 130886, "ictalurus furcatus": 103276, "ictiobus bubalus": 103292, "ictiobus cyprinellus": 103293, "ictiobus niger": 103294, "labidesthes sicculus": 103870, "lepisosteus osseus": 58609, "lepisosteus oculatus": 104249, "lepisosteus platostomus": 104250, "lepomis peltastes": 358056, "lepomis auritus": 85365, "lepomis gulosus": 104252, "lepomis humilis": 104253, "lepomis megalotis": 1553125, "lepomis microlophus": 85127, "lota lota": 104813, "lucania parva": 104824, "luxilus cornutus": 58618, "luxilus chrysocephalus": 104867, "lythrurus umbratilis": 104961, "macrhybopsis storeriana": 104988, "margariscus nachtriebi": 224440, "margariscus margarita": 105208, "menidia beryllina": 105567, "menidia menidia": 146827, "micropterus punctulatus": 1627796, "miniellus anogenus": 1674644, "miniellus heterodon": 1545652, "miniellus stramineus": 1660925, "minytrema melanops": 105905, "misgurnus anguillicaudatus": 128425, "monopterus albus": 53511, "morone chrysops": 106195, "moxostoma hubbsi": 106213, "moxostoma valenciennesi": 106221, "moxostoma breviceps": 62028, "moxostoma duquesnei": 1316284, "moxostoma erythrurum": 106212, "mugil cephalus": 106222, "mugil curema": 179537, "myoxocephalus quadricornis": 225387, "myoxocephalus thompsonii": 106352, "myoxocephalus aenaeus": 203490, "nocomis biguttatus": 107069, "nocomis micropogon": 107072, "notropis atherinoides": 58620, "notropis bifrenatus": 107210, "notropis heterolepis": 58623, "notropis rubellus": 107253, "notropis amoenus": 107203, "notropis ariommus": 107204, "notropis photogenis": 107249, "noturus flavus": 58653, "noturus gyrinus": 58649, "noturus insignis": 61485, "noturus eleutherus": 107278, "noturus miurus": 107291, "noturus stigmosus": 107297, "oncorhynchus clarkii": 68075, "oncorhynchus gorbuscha": 107570, "oncorhynchus kisutch": 53692, "oncorhynchus mykiss": 47516, "oncorhynchus nerka": 69922, "oncorhynchus tshawytscha": 54191, "oncorhynchus keta": 107572, "opsopoeodus emiliae": 107741, "osmerus mordax": 179504, "paranotropis buchanani": 1545661, "percina caprodes": 58626, "percina copelandi": 109077, "percina bimaculata": 227438, "percina evides": 1684238, "percina macrocephala": 109087, "percina maculata": 109089, "percina peltata": 109097, "percina sciera": 109101, "percina shumardi": 109102, "percopsis omiscomaycus": 109113, "pimephales promelas": 109536, "pimephales vigilax": 109538, "platichthys flesus": 109631, "polyodon spathula": 54721, "pomoxis nigromaculatus": 49594, "pomoxis annularis": 49593, "prosopium cylindraceum": 110661, "prosopium coulterii": 110660, "proterorhinus semilunaris": 110671, "pungitius pungitius": 48399, "pylodictis olivaris": 81552, "rhinichthys cataractae": 111654, "rhinichthys obtusus": 84498, "rhodeus amarus": 111757, "salmo salar": 48648, "salmo trutta": 47518, "salvelinus alpinus": 111974, "salvelinus fontinalis": 49596, "sander canadensis": 48155, "scaphirhynchus platorynchus": 112107, "scardinius erythrophthalmus": 112118, "strongylura marina": 113308, "syngnathus fuscus": 146828, "trinectes maculatus": 56047, "umbra pygmaea": 114748, "esox americanus ssp. vermiculatus": 58650, "esox lucius x esox masquinongy": 417618, "etheostoma camurum": 1556843, "etheostoma maculatum": 1556770, "etheostoma tippecanoe": 1556772, "notropis blennius": 1545614, "notropis chalybaeus": 1545659, "notropis dorsalis": 1545654, "notropis procne": 1545607, "percina oxyrhynchus": 109094, "salvelinus fontinalis x salvelinus namaycush": 415468};
/* Saltwater Missing taxa (check-up n°3, 16 Dec 2026): 164 direct links;
   SWa 23 Careproctus longipinnis is deliberately absent — its iNaturalist
   taxon is inactive with no successor, so it falls back to taxon search. */
const INAT_TAXA_SW = {"amblyraja radiata": 48402, "ammodytes americanus": 213402, "ammodytes dubius": 213403, "anarhichas denticulatus": 213518, "anarhichas lupus": 213519, "anarhichas minor": 213520, "anisarchus medius": 213639, "arctogadus glacialis": 214096, "arctozenus risso": 214112, "argentina silus": 318007, "argyropelecus gigas": 459328, "artediellus atlanticus": 214212, "artediellus uncinatus": 214215, "aspidophoroides monopterygius": 214489, "aspidophoroides olrikii": 607872, "bathylagus euryops": 459177, "bathyraja spinicauda": 95526, "benthosema glaciale": 215151, "boreogadus saida": 215318, "borostomias antarcticus": 459178, "careproctus ranula": 216118, "careproctus reinhardti": 216119, "centroscyllium fabricii": 96968, "ceratias holboelli": 1605875, "chauliodus sloani": 120645, "clupea harengus": 97990, "cottunculus microps": 217661, "cryptacanthodes maculatus": 217788, "cryptopsaras couesii": 217839, "cyclothone microdon": 217974, "dactylopterus volitans": 55016, "enchelyopus cimbrius": 219127, "epigonus pandionis": 317093, "eumesogrammus praecisus": 219756, "eumicrotremus terraenovae": 459183, "gadus morhua": 63740, "gadus ogac": 1316214, "gaidropsarus ensis": 459173, "glyptocephalus cynoglossus": 220480, "gobiosoma ginsburgi": 220509, "gymnelus retrodorsalis": 450430, "gymnelus viridis": 101883, "harengula jaguana": 179571, "helicolenus dactylopterus": 118629, "hemitripterus americanus": 47634, "hippoglossoides platessoides": 221382, "hoplostethus mediterraneus": 120620, "icelus bicornis": 222147, "icelus spatula": 222150, "isurus oxyrinchus": 69677, "lamna nasus": 63508, "lampadena speculigera": 222641, "lampanyctus macdonaldi": 120706, "leptagonus decagonus": 223403, "leptoclinus maculatus": 223433, "leucoraja ocellata": 104540, "limanda ferruginea": 1316547, "liopsetta putnami": 1316545, "liparis atlanticus": 223889, "liparis bathyarcticus": 615884, "liparis coheni": 223891, "liparis fabricii": 223893, "liparis tunicatus": 223900, "lophius americanus": 194675, "lumpenus fabricii": 224162, "lumpenus lampretaeformis": 224163, "lycenchelys paxillus": 224173, "lycenchelys verrillii": 60629, "lycodes esmarkii": 224186, "lycodes lavalaei": 224187, "lycodes polaris": 224192, "lycodes terraenovae": 224197, "lycodes vahlii": 224199, "malacocephalus occidentalis": 105109, "malacoraja senta": 105124, "mallotus villosus": 165100, "melanogrammus aeglefinus": 82351, "melanostigma atlanticum": 224813, "menticirrhus littoralis": 179544, "micromesistius poutassou": 120702, "myctophum punctatum": 225372, "myxine limosa": 317235, "nemichthys scolopaceus": 67619, "neoscopelus macrolepidotus": 225733, "nezumia bairdii": 225943, "notacanthus chemnitzii": 225999, "notoscopelus kroyeri": 458048, "paraliparis calidus": 227029, "paraliparis copei": 187997, "peprilus triacanthus": 179507, "pholis fasciata": 450441, "pholis gunnellus": 152974, "phycis chesteri": 450418, "polyipnus clarus": 109976, "polymetme corythaeola": 317309, "rajella fyllae": 111545, "reinhardtius hippoglossoides": 229837, "scomberesox saurus": 120672, "scophthalmus aquosus": 61388, "sebastes fasciatus": 112417, "sebastes mentella": 112419, "sebastes norvegicus": 230758, "serrivomer beanii": 459451, "somniosus microcephalus": 112841, "squalus acanthias": 52306, "stomias boa": 775942, "synaphobranchus kaupii": 113564, "tautogolabrus adspersus": 51390, "triglops murrayi": 232945, "triglops nybelini": 232946, "urophycis tenuis": 233277, "xenodermichthys copei": 317453, "zoarces americanus": 233996, "archosargus probatocephalus": 49750, "astroscopus guttatus": 214509, "bairdiella chrysoura": 179512, "balistes capriscus": 49606, "carcharhinus obscurus": 96762, "carcharhinus plumbeus": 53583, "carcharias taurus": 96768, "centropristis striata": 83439, "conger oceanicus": 131408, "anchoa hepsetus": 146829, "chaetodipterus faber": 49316, "chilomycterus schoepfii": 82264, "cynoscion regalis": 154500, "gobiesox strumosus": 179586, "hypanus say": 623856, "hypsoblennius hentz": 179553, "leiostomus xanthurus": 179563, "leucoraja erinacea": 1383579, "menticirrhus americanus": 179545, "menticirrhus saxatilis": 179547, "micropogonias undulatus": 146600, "mustelus canis": 49961, "myliobatis freminvillei": 106322, "opsanus tau": 51372, "paralichthys dentatus": 53744, "pogonias cromis": 57814, "pomatomus saltatrix": 50984, "prionotus carolinus": 56042, "prionotus evolans": 56041, "prionotus scitulus": 49616, "rhinoptera bonasus": 82385, "rostroraja eglanteria": 1032432, "seriola zonata": 133676, "sphoeroides maculatus": 146796, "stenotomus chrysops": 56043, "tautoga onitis": 52547, "brosme brosme": 215458, "abudefduf saxatilis": 49402, "chaetodon capistratus": 52956, "chaetodon ocellatus": 49273, "chaetodon striatus": 97202, "fistularia tabacaria": 47242, "haemulon aurolineatum": 49950, "holacanthus bermudensis": 49632, "kyphosus sectatrix": 131523, "lobotes surinamensis": 120694, "lutjanus griseus": 49509, "pomacanthus arcuatus": 49427, "pomacanthus paru": 49257, "pterois volitans": 47280, "selene vomer": 179469, "stegastes adustus": 49923, "stegastes leucostictus": 180708};
const agoLabel=(dateStr)=>{ if(!dateStr) return ''; const d=new Date(dateStr+'T12:00:00'); if(isNaN(d)) return ''; const days=Math.floor((Date.now()-d.getTime())/86400000); if(days<0) return ''; const fr=lang==='fr'; if(days===0) return fr?"aujourd'hui":'today'; if(days<30) return fr?('il y a '+days+(days>1?' jours':' jour')):(days+(days>1?' days ago':' day ago')); const months=Math.floor(days/30.44); if(months<12) return fr?('il y a '+months+' mois'):(months+(months>1?' months ago':' month ago')); const years=Math.floor(months/12); const rem=months%12; if(fr) return 'il y a '+years+(years>1?' ans':' an')+(rem?(' et '+rem+' mois'):''); return years+(years>1?' years':' year')+(rem?(' and '+rem+(rem>1?' months':' month')):'')+' ago'; };
function openPopup(id) {
  popupCurrentId = id;
  const f = state.fish.find((x) => x.id === id) || state.pending.find((x) => x.id === id);
  if (!f) return;
  const isMissing = f.status === 'missing';
  const isPending = f.status === 'pending';
  /* Page of origin: clickable regions/zones return there. A mirror
     opened from Saltwater shows its saltwater regions; from Freshwater,
     its freshwater regions — same single fiche either way. */
  const originGal = (route.name === 'gallery' && (route.gallery === 'missing' || route.gallery === 'missing_sw'))
    ? route.gallery : (f.gallery === 'missing_sw' ? 'missing_sw' : 'missing');
  const fromSw = isMissing && originGal === 'missing_sw';
  const title = isMissing ? (codeBadge(f) + ' · ' + esc(primaryName(f)))
    : (isPending ? esc(primaryName(f)) : ('#' + f.num + ' ' + esc(primaryName(f))));
  const waterLabel = fromSw ? 'Saltwater' : f.gallery === 'subspecies' ? (f.water || 'Freshwater') : (f.category || '—');
  const big = (f.photo ? '<img class="bigphoto" src="' + f.photo + '" alt="' + esc(primaryName(f)) + '">'
    : '<img class="bigphoto" src="mystery-fish.png" alt="' + esc(primaryName(f)) + '">')
    + (f.photo && f.photo.includes('-maine.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawings provided courtesy of the Maine Department of Marine Resources Recreational Fisheries program and the Maine Outdoor Heritage Fund.</p>' : '')
    + (f.photo && f.photo.includes('-ctdeep.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Connecticut DEEP / eRegulations.</p>' : '')
    + (f.photo && f.photo.includes('-njdigest.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: New Jersey Marine Digest 2022.</p>' : '')
    + (f.photo && f.photo.includes('-delaware-raver.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by Duane Raver, Jr. Source: Delaware DNREC.</p>' : '')
    + (f.photo && f.photo.includes('-delaware-dfw.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by Delaware Division of Fish and Wildlife.</p>' : '')
    + (f.photo && f.photo.includes('-nps-raver.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by Duane Raver, Jr. Source: NPS.</p>' : '')
    + (f.photo && f.photo.includes('-ian-ccbysa.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Kim Kraeer, Lucy Van Essen-Fishman, Integration and Application Network (ian.umces.edu/media-library) — CC BY-SA 4.0.</p>' : '')
    + (f.photo && f.photo.includes('-scielo.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Bussing &amp; López (2010), Revista de Biología Tropical 58 (suppl. 2).</p>' : '')
    + (f.photo && f.photo.includes('-stuart-scuba.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Stuart Scuba.</p>' : '')
    + (f.photo && f.photo.includes('-fao1990.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: FAO (1990).</p>' : '')
    + (f.photo && f.photo.includes('-auteur-inconnu.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: author unknown.</p>' : '')
    + (f.photo && f.photo.includes('-bourque1995.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by Susan Laurie Bourque, Encyclopedia of Canadian Fishes (1995).</p>' : '')
    + (f.photo && f.photo.includes('-cmn-douglas.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by C. Douglas / Canadian Museum of Nature.</p>' : '')
    + (f.photo && f.photo.includes('-dfo1980.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: DFO Bulletin 208 (1980), Crown copyright Canada.</p>' : '')
    + (f.photo && f.photo.includes('-fishbase.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: FishBase.</p>' : '')
    + (f.photo && f.photo.includes('-tottenham1995.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by John L. Tottenham (1995).</p>' : '')
    + (f.photo && f.photo.includes('-artsdatabanken.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by Jan Fekjan / Artsdatabanken.</p>' : '')
    + (f.photo && f.photo.includes('-faroe-seafood.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Faroe Islands Seafood.</p>' : '')
    + (f.photo && f.photo.includes('-figueiredo1978.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Figueiredo &amp; Menezes (1978), via FishBase.</p>' : '')
    + (f.photo && f.photo.includes('-havstovan.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Havstovan.</p>' : '')
    + (f.photo && f.photo.includes('-scandposters.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Scandposters.</p>' : '')
    + (f.photo && f.photo.includes('-allfishes.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: allfishes.org.</p>' : '')
    + (f.photo && f.photo.includes('-fwc-peebles.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Diane Rome Peebles / Florida FWC.</p>' : '')
    + (f.photo && f.photo.includes('-nebraska-gpc.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Nebraska Game and Parks Commission.</p>' : '')
    + (f.photo && f.photo.includes('-artdatabanken.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: SLU Artdatabanken.</p>' : '')
    + (f.photo && f.photo.includes('-britannica.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Encyclopaedia Britannica.</p>' : '')
    + (f.photo && f.photo.includes('-blinker.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: BLINKER.</p>' : '')
    + (f.photo && f.photo.includes('-vecsei.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Paul Vecsei.</p>' : '')
    + (f.photo && f.photo.includes('-tomelleri.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Joseph R. Tomelleri.</p>' : '')
    + (f.photo && f.photo.includes('-maryland-dnr.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Kevin Ensor / Maryland DNR.</p>' : '')
    + (f.photo && f.photo.includes('-fao.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: FAO.</p>' : '')
    + (f.photo && f.photo.includes('-wurtz.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Maurizio Würtz.</p>' : '')
    + (f.photo && f.photo.includes('-sharkdatalab.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Shark Data Lab.</p>' : '')
    + (f.photo && f.photo.includes('-dnrec.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Delaware DNREC.</p>' : '')
    + (f.photo && f.photo.includes('-stuartscuba.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Stuart Scuba.</p>' : '')
    + (f.photo && f.photo.includes('-guidesly.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Guidesly.</p>' : '')
    + (f.photo && f.photo.includes('-chartingnature.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Charting Nature.</p>' : '')
    + (f.photo && f.photo.includes('-gulfcouncil.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Gulf Council.</p>' : '')
    + (f.photo && f.photo.includes('-nysdec.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: NYSDEC via Fisheries and Oceans Canada.</p>' : '')
    + (f.photo && f.photo.includes('-nystrom.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Bente Olesen Nyström.</p>' : '')
    + (f.photo && f.photo.includes('-naturporten.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Naturporten – Kirsten Hjørne.</p>' : '')
    + (f.photo && f.photo.includes('-noaa.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: NOAA Fisheries.</p>' : '')
    + (f.photo && f.photo.includes('-noaa-tr107.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: NOAA Technical Report NMFS 107 (1992), ill. Mark Grace.</p>' : '')
    + (f.photo && f.photo.includes('-rawpixel-ccby.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: rawpixel.com — CC BY 4.0.</p>' : '')
    + (f.photo && f.photo.includes('-grzimek-adw.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Grzimek, via Animal Diversity Web.</p>' : '')
    + (f.photo && f.photo.includes('-seafoodwatch.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Seafood Watch / Monterey Bay Aquarium.</p>' : '')
    + (f.photo && f.photo.includes('-fishesoftexas.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Fishes of Texas.</p>' : '')
    + (f.photo && f.photo.includes('-angelmagazin.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Christoph Hein / Angelmagazin.de.</p>' : '')
    + (f.photo && f.photo.includes('-chrisp.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Hugh Chrisp / NY Biological Survey.</p>' : '')
    + (f.photo && f.photo.includes('-petersen.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Petersen.</p>' : '')
    + (f.photo && f.photo.includes('-fourchettebleue.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Fourchette bleue / Exploramer.</p>' : '')
    + (f.photo && f.photo.includes('-poll.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Poll (1953).</p>' : '')
    + (f.photo && f.photo.includes('-baldwin.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Baldwin.</p>' : '')
    + (f.photo && f.photo.includes('-rogers.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Rogers.</p>' : '')
    + (f.photo && f.photo.includes('-kraftcarlson.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Kraft, Carlson & Carlson.</p>' : '')
    + (f.photo && f.photo.includes('-lynch.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Patrick J. Lynch.</p>' : '')
    + (f.photo && f.photo.includes('-marinewise.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: MarineWise.</p>' : '')
    + (f.photo && f.photo.includes('-bhl.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Biodiversity Heritage Library.</p>' : '')
    + (f.photo && f.photo.includes('-melin.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Shiere Melin.</p>' : '')
    + (f.photo && f.photo.includes('-chesapeake.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: Chesapeake Bay Program.</p>' : '')
    + (f.photo && f.photo.includes('-fekjan-ccbysa.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Illustration by Jan Fekjan — CC BY-SA 4.0.</p>' : '')
    + (f.photo && f.photo.includes('-fao2002.jpg') ? '<p class="small" style="margin:4px 0 0;opacity:.75">Drawing source: FAO (2002).</p>' : '');
  let captureRows = '';
  if (isMissing && fromSw) {
    const sregs = saltRegions(f);
    captureRows =
      '<div><dt>' + esc(t('zone_label')) + ':</dt><dd>' + presenceZones(f).map((z) => '<button class="linklike" data-link="zone" data-val="' + z + '">' + esc(zoneLabel(z)) + '</button>').join(', ') + '</dd></div>' +
      '<div><dt>' + esc(t('country')) + ':</dt><dd>' + esc(countriesFor(sregs).join(', ') || '—') + '</dd></div>' +
      (sregs.length ? '<div><dt>' + esc(t('regions')) + ':</dt><dd>' + sregs.map((r) => '<button class="linklike" data-link="region" data-val="' + esc(r) + '">' + esc(r) + '</button>').join(', ') + '</dd></div>' : '') +
      (f.suggested_place ? '<div><dt>' + esc(t('suggested_place')) + ':</dt><dd>' + esc(f.suggested_place) + '</dd></div>' : '') +
      (f.when ? '<div><dt>' + esc(t('when')) + ':</dt><dd>' + esc(f.when) + '</dd></div>' : '');
  } else if (isMissing) {
    captureRows =
      '<div><dt>' + esc(t('country')) + ':</dt><dd>' + (countryLabel(f) ? countryLabel(f).split(', ').map((c) => '<button class="linklike" data-link="country" data-val="' + esc(c) + '">' + esc(c) + '</button>').join(', ') : '—') + '</dd></div>' +
      ((f.regions || []).length ? '<div><dt>' + esc(t('regions')) + ':</dt><dd>' + f.regions.map((r) => '<button class="linklike" data-link="region" data-val="' + esc(r) + '">' + esc(r) + '</button>').join(', ') + '</dd></div>' : '') +
      (f.suggested_place ? '<div><dt>' + esc(t('suggested_place')) + ':</dt><dd>' + esc(f.suggested_place) + '</dd></div>' : '') +
      (f.when ? '<div><dt>' + esc(t('when')) + ':</dt><dd>' + esc(f.when) + '</dd></div>' : '');
  } else {
    captureRows =
       '<div><dt>' + esc(t('date')) + ':</dt><dd>' + (f.date ? '<button class="linklike" data-link="year" data-val="' + esc(String(f.date).slice(0,4)) + '">' + esc(f.date) + '</button> <span class="small">(' + esc(agoLabel(f.date)) + ')</span>' : '—') + '</dd></div>' +
      '<div><dt>' + esc(t('country')) + ':</dt><dd>' + (f.country ? '<button class="linklike" data-link="country" data-val="' + esc(f.country) + '">' + esc(f.country) + '</button>' : '—') + '</dd></div>' +
      '<div><dt>' + esc(t('place')) + ':</dt><dd>' + (f.place ? '<button class="linklike" data-link="place" data-val="' + esc(f.place) + '">' + esc(f.place) + '</button>' : '—') + '</dd></div>';
  }
  const _ni = popupNavIds.indexOf(f.id);
  const _nav = _ni >= 0 ? '<div class="popup-nav"><button id="popPrev" type="button"' + (_ni === 0 ? ' disabled' : '') + '>‹</button><span>' + (_ni + 1) + ' / ' + popupNavIds.length + '</span><button id="popNext" type="button"' + (_ni === popupNavIds.length - 1 ? ' disabled' : '') + '>›</button></div>' : '';
  $('#popupContent').innerHTML = _nav + '<h2>' + title + (isPending ? ' <span class="pill-unc">' + esc(t('unconfirmed')) + '</span>' : '') + (f.gallery === 'missing_tmp' ? ' <span class="pill-tmp">' + esc(t('tmp_to_validate')) + '</span>' : '') + (designationLabel(f) ? ' <span class="pill-desig">' + esc(designationLabel(f)) + '</span>' : '') + (isEndemicFish(f) ? ' <span class="pill-end">★ ' + esc(t('endemic')) + '</span>' : '') + (adminUnlocked && isUniqueRegion(f, originGal) ? ' <span class="pill-uniq">◆ ' + esc(t('unique_region')) + '</span>' : '') + '</h2>' + big +
    '<div class="cols"><div><h3>' + esc(t('identification')) + '</h3><dl>' +
    '<div><dt>' + esc(t('scientific')) + ':</dt><dd><i>' + esc(f.scientific) + '</i></dd></div>' +
    '<div><dt>' + esc(t('english')) + ':</dt><dd>' + esc(f.name_en) + '</dd></div>' +
    '<div><dt>' + esc(t('french')) + ':</dt><dd>' + esc(f.name_fr) + '</dd></div>' +
    (f.local ? '<div><dt>' + esc(t('local_name')) + ':</dt><dd>' + esc(f.local) + '</dd></div>' : '') +
    '<div><dt>' + esc(t('family')) + ':</dt><dd><button class="linklike" data-link="family" data-val="' + esc(f.family) + '">' + esc(f.family) + '</button></dd></div></dl>' +
    '<h3 style="margin-top:14px">' + esc(t('water_type')) + '</h3><span class="water' + (waterLabel === 'Saltwater' ? ' salt' : '') + '">' + esc(waterLabel) + '</span></div>' +
    '<div><h3>' + esc(t('capture')) + '</h3><dl>' + captureRows + '</dl>' +
    (f.inaturalist ? '<p><a class="inat-btn" href="' + esc(f.inaturalist) + '" target="_blank" rel="noopener"><img class="inat-logo" src="inat-logo.png" alt="">' + 'iNaturalist</a></p>' : (isMissing && f.scientific && String(f.scientific).toLowerCase() !== 'cottus sp. 7' ? '<p><a class="inat-btn" href="https://www.inaturalist.org/taxa/' + ((f.gallery === 'missing_sw' ? INAT_TAXA_SW[String(f.scientific).toLowerCase()] : INAT_TAXA[String(f.scientific).toLowerCase()]) || ('search?q=' + encodeURIComponent(f.scientific))) + '" target="_blank" rel="noopener"><img class="inat-logo" src="inat-logo.png" alt="">iNaturalist</a></p>' : '')) +
    '</div></div>' +
    (f.notes && (!isMissing || adminUnlocked || f.gallery === 'missing_tmp') ? '<h3 style="margin-top:16px">' + esc(t('notes')) + '</h3><p class="notes">' + esc(f.notes) + '</p>' : '') +
    (isPending ? '<p class="unconfirmed-note">' + esc(t('unconfirmed_note')) + '</p>' : '') +
    '<button class="share-btn" id="shareBtn">↗ ' + esc(t('share')) + '</button>' +
    '<button class="share-btn" id="cardBtn" style="margin-left:8px">🃏 ' + esc(t('card_btn')) + '</button>' +
    (!isMissing && adminUnlocked ? '<button class="share-btn" id="editBtn" style="margin-left:8px">✎ ' + esc(t('edit_btn')) + '</button>' : '') +
    (isMissing && ['missing', 'missing_rt', 'missing_v'].includes(f.gallery) && adminUnlocked && f.dbId ? '<button class="share-btn" id="prioBtn" style="margin-left:8px">' + esc(f.priority ? t('prio_remove') : t('prio_add')) + '</button>' : '') +
    (isMissing && ['missing', 'missing_rt', 'missing_v', 'missing_sw'].includes(f.gallery) && adminUnlocked && f.dbId ? '<button class="share-btn" id="prioSwBtn" style="margin-left:8px">' + esc(isSaltwaterPriority(f) ? t('prio_sw_remove') : t('prio_sw_add')) + '</button>' : '') +
    (isMissing && adminUnlocked && f.dbId ? '<div style="margin-top:14px"><label>' + esc(t('f_local')) + '</label><input id="localNameInput" value="' + esc(f.local || '') + '" style="max-width:260px"> <button class="share-btn" id="localNameBtn">' + esc(t('local_save')) + '</button></div>' : '') +
    (isMissing && adminUnlocked && f.dbId && (f.gallery === 'missing_sw' || isMirror(f)) ? '<div style="margin-top:10px"><label>' + esc(t('sw_regions_label')) + '</label><input id="swRegionsInput" value="' + esc(saltRegions(f).join(', ')) + '" style="max-width:340px"> <button class="share-btn" id="swRegionsBtn">' + esc(t('sw_regions_save')) + '</button></div>' : '');
  $('#popup').hidden = false;
  const _pv = $('#popPrev'); if (_pv) _pv.addEventListener('click', () => { const i = popupNavIds.indexOf(f.id); if (i > 0) openPopup(popupNavIds[i - 1]); });
  const _nx = $('#popNext'); if (_nx) _nx.addEventListener('click', () => { const i = popupNavIds.indexOf(f.id); if (i >= 0 && i < popupNavIds.length - 1) openPopup(popupNavIds[i + 1]); });
  const bp = document.querySelector('#popupContent .bigphoto');
  if (bp) bp.addEventListener('click', () => bp.classList.toggle('fullscreen'));
  document.querySelectorAll('#popupContent [data-link]').forEach((el) => el.addEventListener('click', () => {
    const kind = el.getAttribute('data-link'), val = el.getAttribute('data-val');
    const gal = isMissing ? originGal : (['main', 'subspecies', 'hybrids'].includes(f.gallery) ? f.gallery : 'main');
    galFilters = { q: '', family: '', type: '', code: '', country: '', place: '', year: '', region: '', zone: '', endemic: false, unique: false, sort: 'number', dir: (gal === 'missing' || gal === 'missing_sw') ? 'asc' : 'desc' };
    if (kind === 'family') galFilters.family = val;
    if (kind === 'country') galFilters.country = val;
    if (kind === 'place') galFilters.place = val;
    if (kind === 'region') galFilters.region = val;
    if (kind === 'zone') galFilters.zone = val;
    if (kind === 'year') galFilters.year = val;
    window._lastGal = gal; closePopup(); go({ name: 'gallery', gallery: gal });
  }));
  $('#shareBtn').addEventListener('click', () => shareFish(f));
  const cb = $('#cardBtn'); if (cb) cb.addEventListener('click', () => f.status === 'missing' ? makeMissingCard(f) : makeCard(f));
  const pb = $('#prioBtn'); if (pb) pb.addEventListener('click', () => togglePriority(f));
  const psb = $('#prioSwBtn'); if (psb) psb.addEventListener('click', () => togglePrioritySw(f));
  const lb = $('#localNameBtn'); if (lb) lb.addEventListener('click', () => { f.local = $('#localNameInput').value.trim(); queueOp({ kind: 'localName', table: tableForGallery(f.gallery), dbId: f.dbId, value: f.local }); saveState(); openPopup(f.id); });
  const sb2 = $('#swRegionsBtn'); if (sb2) sb2.addEventListener('click', () => {
    const regs = $('#swRegionsInput').value.split(',').map((x) => x.trim()).filter(Boolean);
    if (f.gallery === 'missing_sw') { f.regions = regs; f.sw_regions = regs; f.countries = countriesFor(regs); f.country = f.countries[0] || ''; }
    else f.sw_regions = regs;
    queueOp({ kind: 'swRegions', table: tableForGallery(f.gallery), column: f.gallery === 'missing_sw' ? 'regions' : 'sw_regions', dbId: f.dbId, value: regs.join(', ') });
    saveState(); openPopup(f.id);
  });
  const eb = $('#editBtn'); if (eb) eb.addEventListener('click', () => { closePopup(); pendingEditId = f.id; go({ name: 'admin' }); });
}
function closePopup() { $('#popup').hidden = true; $('#popup').classList.remove('regions-full'); }
/* ----- QR code to the public site (shown in person, e.g. while travelling) ----- */
async function openRegions() {
  let svg = '<img class="bigregions" src="regions-map.svg" alt="' + esc(t('regions_title')) + '">';
  try {
    const txt = await (await fetch('regions-map.svg')).text();
    svg = txt.replace('<svg ', '<svg class="bigregions" ').replace(/<path d="([^"]+)" fill="(#[0-9a-fA-F]+)"><title>(Québec|Vermont|Maine)<\/title><\/path>/g, '<path class="region-hit" data-region="$3" d="$1" fill="$2"><title>$3</title></path>');
  } catch (e) {}
  $('#popupContent').innerHTML = '<h2>' + esc(t('regions_title')) + '</h2><span class="regions-fullwrap">' + svg + regionsLegendHTML(true) + '</span>';
  $('#popup').classList.add('regions-full'); $('#popup').hidden = false;
}
function openRegionGallery(place) {
  galFilters = { q: '', family: '', type: '', code: '', country: '', place, year: '', region: '', zone: '', endemic: false, unique: false, sort: 'number', dir: 'desc' };
  window._lastGal = 'main'; closePopup(); go({ name: 'gallery', gallery: 'main' });
}
function openQr() {
  $('#popupContent').innerHTML = '<h2>' + esc(t('qr_caption')) + '</h2>' +
    '<img class="bigqr" src="qr-site.svg" alt="QR code — https://ozbak-fishing.github.io/">' +
    '<p class="qr-url">https://ozbak-fishing.github.io/</p>';
  $('#popup').hidden = false;
}
function shareFish(f) {
  const url = location.href.split('#')[0] + '#fish=' + f.id;
  const tag = f.status === 'missing' ? codeOf(f) : (f.num != null ? ('#' + f.num) : t('unconfirmed'));
  const text = tag + ' ' + primaryName(f) + ' (' + f.scientific + ') — Ozbak Lifelist';
  if (navigator.share) navigator.share({ title: 'Ozbak Lifelist', text, url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => alert(url));
  else prompt('Copy this link / Copiez ce lien :', url);
}

/* ----- Instagram catch card (owner-approved design, 2026-11-21) -----
   1080x1350 (4:5), English only, one accent colour per gallery:
   main = brand blue, subspecies = teal, hybrids = purple. The catch
   photo is shown WHOLE (contain) over a blurred cover backdrop. */
const CARD_STYLE = {
  main: { accent: '#004393', tint: '#EAF1F8', label: 'Main species' },
  subspecies: { accent: '#096E80', tint: '#E3F2F5', label: 'Subspecies and variants' },
  hybrids: { accent: '#5E35B1', tint: '#ECE5F7', label: 'Hybrids' }
};
function loadImg(src, cors) {
  return new Promise((res, rej) => {
    const i = new Image();
    if (cors) i.crossOrigin = 'anonymous';
    i.onload = () => res(i); i.onerror = rej; i.src = src;
  });
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
async function makeCard(f) {
  const st = CARD_STYLE[f.gallery] || CARD_STYLE.main;
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#FAF9F8'; ctx.fillRect(0, 0, W, H);
  let photo = null, logo = null, qr = null;
  try { logo = await loadImg('ozbak-logo.png'); } catch (e) {}
  try { qr = await loadImg('qr-site.png'); } catch (e) {}
  if (f.photo) { try { photo = await loadImg(f.photo, true); } catch (e) { try { photo = await loadImg(f.photo); } catch (e2) {} } }
  // frame + header band
  rr(ctx, 18, 18, W - 36, H - 36, 42); ctx.lineWidth = 10; ctx.strokeStyle = st.accent; ctx.stroke();
  rr(ctx, 48, 48, W - 96, 190, 28); ctx.fillStyle = st.accent; ctx.fill();
  let size = 60;
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
  do { ctx.font = '700 ' + size + 'px Arial, sans-serif'; size -= 4; }
  while (ctx.measureText((f.name_en || '').toUpperCase()).width > 690 && size > 30);
  ctx.fillText((f.name_en || '').toUpperCase(), 84, 138);
  ctx.font = '700 36px Arial, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.fillText(st.label, 84, 196);
  ctx.beginPath(); ctx.arc(W - 161, 131, 57, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.fillStyle = st.accent; ctx.font = '700 44px Arial, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(f.status === 'pending' ? '?' : ('#' + (f.num || '')), W - 161, 147); ctx.textAlign = 'left';
  /* The card is English-only by design: an unconfirmed catch gets a gold
     UNCONFIRMED pill under the gallery label; once confirmed, the same
     button regenerates the classic card without it. */
  if (f.status === 'pending') {
    const lw = ctx.measureText(st.label).width;
    ctx.font = '700 30px Arial, sans-serif';
    const uw = ctx.measureText('UNCONFIRMED').width + 44;
    rr(ctx, 84 + lw + 24, 164, uw, 44, 22); ctx.fillStyle = '#E8B84B'; ctx.fill();
    ctx.fillStyle = '#072036'; ctx.fillText('UNCONFIRMED', 84 + lw + 46, 195);
  }
  /* Endemic: same gold pill, on the label row (after UNCONFIRMED when
     the catch is both pending and endemic) so it stays inside the
     header band. */
  if (f.endemic) {
    ctx.font = '700 36px Arial, sans-serif';
    const lw = ctx.measureText(st.label).width;
    let ex = 84 + lw + 24;
    ctx.font = '700 30px Arial, sans-serif';
    if (f.status === 'pending') ex += ctx.measureText('UNCONFIRMED').width + 44 + 24;
    const ew = ctx.measureText('★ ENDEMIC').width + 44;
    rr(ctx, ex, 164, ew, 44, 22); ctx.fillStyle = '#E8B84B'; ctx.fill();
    ctx.fillStyle = '#072036'; ctx.fillText('★ ENDEMIC', ex + 22, 195);
  }
  // scientific + family
  ctx.fillStyle = '#5A697D'; ctx.font = 'italic 34px Georgia, serif';
  const sci = f.scientific || '';
  ctx.fillText(sci, 84, 290);
  const sw = ctx.measureText(sci).width;
  ctx.fillText('·  ' + (f.family || ''), 84 + sw + 14, 290);
  // photo window: blurred cover backdrop + whole photo on top
  const px = 48, py = 318, pw = W - 96, ph = 600;
  rr(ctx, px, py, pw, ph, 18); ctx.save(); ctx.clip();
  if (photo) {
    const s = Math.max(pw / photo.width, ph / photo.height);
    try { ctx.filter = 'blur(28px)'; } catch (e) {}
    ctx.drawImage(photo, px + (pw - photo.width * s) / 2 - 30, py + (ph - photo.height * s) / 2 - 30, photo.width * s + 60, photo.height * s + 60);
    try { ctx.filter = 'none'; } catch (e) {}
    const s2 = Math.min(pw / photo.width, ph / photo.height);
    ctx.drawImage(photo, px + (pw - photo.width * s2) / 2, py + (ph - photo.height * s2) / 2, photo.width * s2, photo.height * s2);
  } else {
    ctx.fillStyle = st.tint; ctx.fillRect(px, py, pw, ph);
    if (logo) ctx.drawImage(logo, px + (pw - 380) / 2, py + (ph - 380) / 2, 380, 380);
  }
  ctx.restore();
  rr(ctx, px, py, pw, ph, 18); ctx.lineWidth = 6; ctx.strokeStyle = st.accent; ctx.stroke();
  // stats box (always English on the card)
  rr(ctx, 48, 952, W - 96, 200, 24); ctx.fillStyle = st.tint; ctx.fill();
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  let dateStr = '—';
  if (f.date) { const p = f.date.split('-'); if (p.length === 3) dateStr = months[parseInt(p[1], 10) - 1] + ' ' + parseInt(p[2], 10) + ', ' + p[0]; }
  const placeStr = [f.place, f.country].filter(Boolean).join(', ') || '—';
  const wtr = f.water ? (f.water.charAt(0).toUpperCase() + f.water.slice(1)) : '';
  const isWater = (wtr === 'Freshwater' || wtr === 'Saltwater');
  const cells = [['DATE', dateStr], ['REGION', placeStr], isWater ? ['WATER', wtr] : ['TYPE', f.category || '—'], ['FAMILY', f.family || '—']];
  cells.forEach((c, i) => {
    const cx = 48 + (i % 2) * ((W - 96) / 2), cy = 952 + Math.floor(i / 2) * 100;
    ctx.fillStyle = '#5A697D'; ctx.font = '700 27px Arial, sans-serif'; ctx.fillText(c[0], cx + 36, cy + 50);
    ctx.fillStyle = '#142335'; ctx.font = '700 36px Arial, sans-serif'; ctx.fillText(c[1], cx + 36, cy + 92);
  });
  // footer: logo + brand + QR
  if (logo) ctx.drawImage(logo, 56, H - 196, 150, 150);
  ctx.fillStyle = '#004393'; ctx.font = '700 42px Arial, sans-serif';
  ctx.fillText('OZBAK — LIFELIST', 226, H - 104);
  if (qr) ctx.drawImage(qr, W - 196, H - 200, 140, 140);
  ctx.fillStyle = '#5A697D'; ctx.font = '26px Arial, sans-serif';
  ctx.fillText('My lifelist', W - 196, H - 28);
  // present: preview + share / download
  const url = cv.toDataURL('image/png');
  $('#popupContent').innerHTML = '<h2>' + esc(t('card_title')) + '</h2>' +
    '<img class="bigphoto" src="' + url + '" alt="Instagram card">' +
    '<button class="share-btn" id="cardShareBtn">↗ ' + esc(t('share')) + '</button>' +
    '<a class="share-btn" style="margin-left:8px;text-decoration:none;display:inline-block" href="' + url + '" download="ozbak-card-' + (f.num || 'x') + '.png">⬇ ' + esc(t('download')) + '</a>';
  $('#popup').hidden = false;
  $('#cardShareBtn').addEventListener('click', async () => {
    try {
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const file = new File([blob], 'ozbak-card-' + (f.num || 'x') + '.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      if (navigator.share) { await navigator.share({ title: 'Ozbak Lifelist', text: '#' + (f.num || '') + ' ' + (f.name_en || '') + ' — Ozbak Lifelist' }); return; }
    } catch (e) {}
    const a = document.createElement('a'); a.href = url; a.download = 'ozbak-card-' + (f.num || 'x') + '.png'; a.click();
  });
}


/* ----- TCG-style "looking for info" card for Missing fiches -----
   Owner design validated 2026-12-09: drawing or mystery fish, basic
   info + local name when present, NO country/region, English first
   then French, request for info/help, Instagram + QR. */
async function makeMissingCard(f) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const NAVY = '#072036', GOLD = '#E8B84B', LIGHT = '#EAF1F8';
  const tier = codeTier(f);
  const badgeColor = tier === 'Qc' ? '#004393' : tier === 'Rt' ? '#2E7D32' : tier === 'V' ? '#6A1B9A' : /^SW/.test(tier) ? '#0e9594' : '#E65100';
  ctx.fillStyle = NAVY; ctx.fillRect(0, 0, W, H);
  let photo = null, logo = null, qr = null;
  try { logo = await loadImg('ozbak-logo.png'); } catch (e) {}
  try { qr = await loadImg('qr-site.png'); } catch (e) {}
  const src = f.photo || 'mystery-fish.png';
  try { photo = await loadImg(src, true); } catch (e) { try { photo = await loadImg(src); } catch (e2) {} }
  const center = (y, text, font, fill) => { ctx.font = font; ctx.fillStyle = fill; ctx.textAlign = 'center'; ctx.fillText(text, W / 2, y); ctx.textAlign = 'left'; };
  const fit = (text, weight, size, maxW) => { let z = size; do { ctx.font = weight + ' ' + z + 'px Arial, sans-serif'; z -= 2; } while (ctx.measureText(text).width > maxW && z > 20); return ctx.font; };
  rr(ctx, 24, 24, W - 48, H - 48, 36); ctx.lineWidth = 6; ctx.strokeStyle = GOLD; ctx.stroke();
  center(102, 'LOOKING FOR INFO', '700 54px Arial, sans-serif', GOLD);
  center(146, 'Recherche d’info', '34px Arial, sans-serif', '#fff');
  const code = codeBadge(f);
  ctx.font = '700 36px Arial, sans-serif';
  const bw = ctx.measureText(code).width + 56;
  rr(ctx, 64, 168, bw, 60, 30); ctx.fillStyle = badgeColor; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText(code, 64 + 28, 210);
  center(210, 'OZBAK LIFELIST', '700 30px Arial, sans-serif', LIGHT);
  rr(ctx, 64, 248, W - 128, 500, 24); ctx.fillStyle = '#fff'; ctx.fill();
  if (photo) {
    ctx.save(); rr(ctx, 64, 248, W - 128, 500, 24); ctx.clip();
    const sc = Math.min(920 / photo.width, 468 / photo.height);
    ctx.drawImage(photo, (W - photo.width * sc) / 2, 248 + (500 - photo.height * sc) / 2, photo.width * sc, photo.height * sc);
    ctx.restore();
  }
  rr(ctx, 64, 248, W - 128, 500, 24); ctx.lineWidth = 4; ctx.strokeStyle = GOLD; ctx.stroke();
  const nameEn = f.name_en || f.name_fr || f.scientific || '';
  const nameFr = f.name_fr && f.name_fr !== nameEn ? f.name_fr : '';
  center(830, nameEn, fit(nameEn, '700', 58, 920), '#fff');
  let y = 830;
  if (nameFr) { y += 52; center(y, nameFr, fit(nameFr, '400', 38, 920), LIGHT); }
  y += 54;
  const sciLine = [f.scientific, f.family].filter(Boolean).join(' · ');
  if (sciLine) center(y, sciLine, fit(sciLine, '400', 34, 920), GOLD);
  if (f.local) {
    rr(ctx, 164, 952, W - 328, 100, 20); ctx.fillStyle = '#103454'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = GOLD; ctx.stroke();
    center(990, 'LOCAL NAME / NOM LOCAL', '700 24px Arial, sans-serif', GOLD);
    center(1034, f.local, fit(f.local, '700', 42, 640), '#fff');
  }
  center(1116, 'Any info or help is welcome!', '700 36px Arial, sans-serif', '#fff');
  center(1158, 'Toute info ou aide est bienvenue !', '30px Arial, sans-serif', LIGHT);
  center(1214, '@ozbak.fishing', '700 34px Arial, sans-serif', GOLD);
  if (logo) ctx.drawImage(logo, 64, H - 190, 110, 110);
  if (qr) { rr(ctx, W - 190, H - 190, 126, 126, 14); ctx.fillStyle = '#fff'; ctx.fill(); ctx.drawImage(qr, W - 182, H - 182, 110, 110); }
  const fname = 'ozbak-recherche-' + code.replace(/\s+/g, '').toLowerCase() + '.png';
  const url = cv.toDataURL('image/png');
  $('#popupContent').innerHTML = '<h2>' + esc(t('card_title')) + '</h2>' +
    '<img class="bigphoto" src="' + url + '" alt="Looking for info card">' +
    '<button class="share-btn" id="cardShareBtn">↗ ' + esc(t('share')) + '</button>' +
    '<a class="share-btn" style="margin-left:8px;text-decoration:none;display:inline-block" href="' + url + '" download="' + fname + '">⬇ ' + esc(t('download')) + '</a>';
  $('#popup').hidden = false;
  $('#cardShareBtn').addEventListener('click', async () => {
    try {
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const file = new File([blob], fname, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      if (navigator.share) { await navigator.share({ title: 'Ozbak Lifelist', text: code + ' ' + nameEn + ' — Looking for info / Recherche d’info' }); return; }
    } catch (e) {}
    const a = document.createElement('a'); a.href = url; a.download = fname; a.click();
  });
}

/* ---------- Fingerprint lock for the Admin (S6) ----------
   A per-device WebAuthn (platform authenticator) gate ON TOP of the
   Supabase password account. The password stays the real credential —
   this lock only stops someone holding the phone from opening the
   Admin tab. Opt-in per device (localStorage); the unlock lasts for
   the app session (sessionStorage) and dies on sign-out. The
   assertion signature is fully verified against the public key
   captured at registration (ES256). Fallback if the fingerprint ever
   fails: disable the lock by re-typing the account password. */
const BIO_KEY = 'ozbakBioGate';
let bioAvailable = false;
let bioChallenge = null;
function b64urlEncode(bytes) { let s = ''; bytes.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64urlDecode(str) { const s = String(str).replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
/* Minimal CBOR decoder — just enough for WebAuthn attestation objects
   (maps, arrays, ints, byte/text strings, simple values). */
function cborDecode(bytes, offset) {
  offset = offset || 0;
  const b = bytes[offset]; const major = b >> 5; const ai = b & 31; let pos = offset + 1;
  const readLen = () => { if (ai < 24) return ai; if (ai === 24) { const v = bytes[pos]; pos += 1; return v; } if (ai === 25) { const v = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; return v; } if (ai === 26) { const v = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0; pos += 4; return v; } throw new Error('CBOR length too large'); };
  if (major === 0) return [readLen(), pos];
  if (major === 1) return [-1 - readLen(), pos];
  if (major === 2 || major === 3) { const len = readLen(); const v = bytes.slice(pos, pos + len); pos += len; return [major === 3 ? new TextDecoder().decode(v) : v, pos]; }
  if (major === 4) { const len = readLen(); const arr = []; for (let i = 0; i < len; i++) { const r = cborDecode(bytes, pos); arr.push(r[0]); pos = r[1]; } return [arr, pos]; }
  if (major === 5) { const len = readLen(); const map = new Map(); for (let i = 0; i < len; i++) { const k = cborDecode(bytes, pos); pos = k[1]; const v = cborDecode(bytes, pos); pos = v[1]; map.set(k[0], v[0]); } return [map, pos]; }
  if (major === 7) { if (ai === 20) return [false, pos]; if (ai === 21) return [true, pos]; if (ai === 22) return [null, pos]; if (ai === 25) { pos += 2; return [0, pos]; } if (ai === 26) { pos += 4; return [0, pos]; } if (ai === 27) { pos += 8; return [0, pos]; } return [ai, pos]; }
  throw new Error('CBOR major ' + major);
}
function coseToJwk(coseBytes) {
  const parsed = cborDecode(coseBytes, 0)[0];
  const x = parsed.get(-2), y = parsed.get(-3);
  if (!x || !y) throw new Error('COSE key incomplete');
  return { kty: 'EC', crv: 'P-256', x: b64urlEncode(x), y: b64urlEncode(y), ext: true };
}
function derToRawSig(der) {
  let pos = 0;
  if (der[pos++] !== 0x30) throw new Error('DER sequence');
  let len = der[pos++]; if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = (len << 8) | der[pos++]; }
  const readInt = () => { if (der[pos++] !== 0x02) throw new Error('DER int'); const l = der[pos++]; let v = der.slice(pos, pos + l); pos += l; while (v.length > 32 && v[0] === 0) v = v.slice(1); const out = new Uint8Array(32); out.set(v, 32 - v.length); return out; };
  const r = readInt(), s = readInt(); const raw = new Uint8Array(64); raw.set(r, 0); raw.set(s, 32); return raw;
}
function bioGate() { try { const g = JSON.parse(localStorage.getItem(BIO_KEY) || 'null'); return g && g.credId && g.jwk ? g : null; } catch (e) { return null; } }
function bioUnlocked() { try { return sessionStorage.getItem('ozbakBioUnlocked') === '1'; } catch (e) { return false; } }
function bioSetUnlocked() { try { sessionStorage.setItem('ozbakBioUnlocked', '1'); } catch (e) {} }
function bioClearUnlocked() { try { sessionStorage.removeItem('ozbakBioUnlocked'); } catch (e) {} }
async function bioRegister() {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const cred = await navigator.credentials.create({ publicKey: {
    challenge, rp: { name: 'Ozbak Lifelist' },
    user: { id: new TextEncoder().encode(session.user_id || 'ozbak'), name: session.email || '', displayName: session.email || '' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
    attestation: 'none', timeout: 60000 } });
  if (!cred) throw new Error('no credential');
  const att = cborDecode(new Uint8Array(cred.response.attestationObject), 0)[0];
  const authData = att.get('authData');
  if (!(authData[32] & 0x40)) throw new Error('no attested credential data');
  const credIdLen = (authData[53] << 8) | authData[54];
  const credId = authData.slice(55, 55 + credIdLen);
  const jwk = coseToJwk(authData.slice(55 + credIdLen));
  localStorage.setItem(BIO_KEY, JSON.stringify({ credId: b64urlEncode(credId), jwk }));
  bioSetUnlocked();
}
async function bioUnlock() {
  const gate = bioGate(); if (!gate) return true;
  bioChallenge = crypto.getRandomValues(new Uint8Array(32));
  const assertion = await navigator.credentials.get({ publicKey: {
    challenge: bioChallenge,
    allowCredentials: [{ type: 'public-key', id: b64urlDecode(gate.credId) }],
    userVerification: 'required', timeout: 60000 } });
  if (!assertion) throw new Error('cancelled');
  const resp = assertion.response;
  const clientData = JSON.parse(new TextDecoder().decode(resp.clientDataJSON));
  if (clientData.type !== 'webauthn.get' || clientData.challenge !== b64urlEncode(bioChallenge)) throw new Error('challenge mismatch');
  const authData = new Uint8Array(resp.authenticatorData);
  if (!(authData[32] & 0x04)) throw new Error('user verification missing');
  const clientHash = await crypto.subtle.digest('SHA-256', resp.clientDataJSON);
  const signed = new Uint8Array(authData.length + clientHash.byteLength);
  signed.set(authData, 0); signed.set(new Uint8Array(clientHash), authData.length);
  const key = await crypto.subtle.importKey('jwk', gate.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRawSig(new Uint8Array(resp.signature)), signed);
  if (!ok) throw new Error('bad signature');
  bioSetUnlocked();
  return true;
}
function bioDisable() { try { localStorage.removeItem(BIO_KEY); } catch (e) {} bioClearUnlocked(); }

/* ----- admin ----- */
/* Diagnostic : liste les opérations en attente dans le panneau Admin pour
   identifier une opération bloquée (type + cible), avec un bouton Retirer
   par opération — retirer une opération abandonne la modification serveur
   qu'elle représente, à n'utiliser que pour une opération qui ne peut pas
   aboutir (ex. un doublon). */
function outboxDiagHTML() {
  if (!state.outbox || !state.outbox.length) return '';
  const short = (v) => (v == null ? '—' : String(v).slice(0, 8));
  const rows = state.outbox.map((op, i) => {
    const f = op.fish || null;
    const name = f ? (f.scientific || f.name_en || f.name_fr || '') : '';
    const target = op.dbId ? ('db:' + short(op.dbId)) : (op.localId ? ('local:' + short(op.localId)) : '');
    const extra = op.insertedDbId ? (' → ins:' + short(op.insertedDbId)) : '';
    return '<div class="small">' + (i + 1) + '. <b>' + esc(op.kind || '?') + '</b>' + (name ? ' — ' + esc(name) : '') + (target ? ' · ' + esc(target) : '') + esc(extra) + ' <button class="btn small ghost" type="button" data-remove-op="' + i + '">Retirer</button></div>';
  }).join('');
  return '<div style="margin-top:10px;padding-top:8px"><b>File d’attente / Outbox (diagnostic)</b>' + rows + '</div>';
}

/* ----- Offline cache by region (Admin): download only the Missing
   drawings of the ticked regions — one download for a whole route,
   shared species fetched once. Images live in the same photo cache
   the service worker reads (ozbak-photos); a small manifest in
   localStorage remembers which regions were prepared so a selection
   can be removed later without touching the others. Future travel
   regions appear automatically once fiches carry them. ----- */
const OFFLINE_CACHE = 'ozbak-photos';
const OFFLINE_KEY = 'ozbakOfflineRegionsV1';
const OFFLINE_LIFELIST = '__lifelist__';
const offlineLabel = (key) => key === OFFLINE_LIFELIST ? t('offline_lifelist') : key.startsWith('__zone_') ? zoneLabel(key.slice(7, -2)) : key;
function offlineManifest() { try { return JSON.parse(localStorage.getItem(OFFLINE_KEY) || '{}') || {}; } catch (e) { return {}; } }
function saveOfflineManifest(m) { try { localStorage.setItem(OFFLINE_KEY, JSON.stringify(m)); } catch (e) {} }
function offlineRegions() {
  const present = [...new Set(missingUnified().flatMap((f) => f.regions || []))];
  return REGIONS.filter((r) => present.includes(r)).concat(present.filter((r) => !REGIONS.includes(r)).sort());
}
function offlineUrlsFor(region) {
  if (region === OFFLINE_LIFELIST) return [...new Set(state.fish.filter((f) => ['main', 'subspecies', 'hybrids'].includes(f.gallery) && f.photo).map((f) => f.photo))];
  /* Saltwater zone pack: SW fiches + mirrors present in the zone;
     shared drawings are downloaded once (Set). */
  if (region.startsWith('__zone_')) { const z = region.slice(7, -2); return [...new Set(missingSaltwater().filter((f) => presenceZones(f).includes(z) && f.photo).map((f) => f.photo))]; }
  return [...new Set(missingUnified().filter((f) => (f.regions || []).includes(region) && f.photo).map((f) => f.photo))];
}
function fmtMB(bytes) { return (bytes / 1e6).toFixed(1).replace('.', lang === 'fr' ? ',' : '.'); }
function offlineStatusHTML() {
  const m = offlineManifest();
  const ready = Object.keys(m).filter((r) => m[r] && (m[r].urls || []).length);
  if (!ready.length) return esc(t('offline_none'));
  return ready.map((r) => '<b>' + esc(offlineLabel(r)) + '</b> : ' + m[r].urls.length + ' ' + esc(t('offline_images')) + ' · ' + fmtMB(m[r].bytes || 0) + (lang === 'fr' ? ' Mo' : ' MB') + ' · ' + esc(t('offline_ready')) + (m[r].at ? ' (' + esc(new Date(m[r].at).toLocaleDateString(lang === 'fr' ? 'fr-CA' : 'en-CA')) + ')' : '')).join('<br>');
}
function offlinePanelHTML() {
  const m = offlineManifest();
  const lifelistBox = '<label style="background:#004393;color:#fff;border-color:#004393;font-weight:700"><input type="checkbox" name="offline-region" value="' + OFFLINE_LIFELIST + '" style="accent-color:#E8B84B"' + (m[OFFLINE_LIFELIST] ? ' checked' : '') + '> ' + esc(t('offline_lifelist')) + ' (' + offlineUrlsFor(OFFLINE_LIFELIST).length + ')' + (m[OFFLINE_LIFELIST] ? ' ✓' : '') + '</label>';
  const boxes = lifelistBox + offlineRegions().map((r) =>
    '<label><input type="checkbox" name="offline-region" value="' + esc(r) + '"' + (m[r] ? ' checked' : '') + '> ' + esc(r) + ' (' + offlineUrlsFor(r).length + ')' + (m[r] ? ' ✓' : '') + '</label>').join('') +
    SW_ZONES.map((z) => { const key = '__zone_' + z + '__'; return '<label style="border-color:#0e9594"><input type="checkbox" name="offline-region" value="' + key + '"' + (m[key] ? ' checked' : '') + '> ' + esc(zoneLabel(z)) + ' (' + offlineUrlsFor(key).length + ')' + (m[key] ? ' ✓' : '') + '</label>'; }).join('');
  return '<div class="panel" id="adm-offline"><div class="panel-head"><h3>' + esc(t('offline_title')) + '</h3><button class="show-btn" type="button" data-toggle-panel="adm-offline-body">' + esc(t('adm_show')) + '</button></div>' +
    '<div id="adm-offline-body" hidden><p>' + esc(t('offline_text')) + '</p>' +
    '<div class="radio-row">' + boxes + '</div>' +
    '<button class="btn ghost" id="offlinePrepareBtn" type="button">' + esc(t('offline_prepare')) + '</button> ' +
    '<button class="btn ghost" id="offlineRemoveBtn" type="button">' + esc(t('offline_remove')) + '</button>' +
    '<div class="small" id="offlineStatus" style="margin-top:8px">' + offlineStatusHTML() + '</div></div></div>';
}
function offlineSelected() {
  return [...document.querySelectorAll('input[name="offline-region"]:checked')].map((el) => el.value);
}
async function prepareOfflineRegions() {
  const status = document.getElementById('offlineStatus');
  const btn = document.getElementById('offlinePrepareBtn');
  const selected = offlineSelected();
  if (!selected.length) { if (status) status.textContent = t('offline_select'); return; }
  if (!window.caches) { if (status) status.textContent = t('offline_unsupported'); return; }
  const perRegion = {};
  const all = new Set();
  selected.forEach((r) => { perRegion[r] = offlineUrlsFor(r); perRegion[r].forEach((u) => all.add(u)); });
  const urls = [...all];
  const bytesByUrl = {};
  const okUrls = new Set();
  let done = 0;
  if (btn) btn.disabled = true;
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    let idx = 0;
    const worker = async () => {
      while (idx < urls.length) {
        const url = urls[idx++];
        try {
          const hit = await cache.match(url);
          if (hit) { bytesByUrl[url] = (await hit.blob()).size; okUrls.add(url); }
          else {
            const res = await fetch(url);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const copy = res.clone();
            bytesByUrl[url] = (await res.blob()).size;
            await cache.put(url, copy);
            okUrls.add(url);
          }
        } catch (e) { /* counted below as missing */ }
        done++;
        if (status) status.textContent = t('offline_downloading').replace('{done}', done).replace('{total}', urls.length);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
    const m = offlineManifest();
    selected.forEach((r) => {
      const ok = perRegion[r].filter((u) => okUrls.has(u));
      m[r] = { urls: ok, bytes: ok.reduce((sum, u) => sum + (bytesByUrl[u] || 0), 0), at: new Date().toISOString() };
    });
    saveOfflineManifest(m);
    const totalBytes = [...okUrls].reduce((sum, u) => sum + (bytesByUrl[u] || 0), 0);
    if (status) status.innerHTML = esc(t('offline_done').replace('{n}', okUrls.size).replace('{mb}', fmtMB(totalBytes)).replace('{regions}', selected.map(offlineLabel).join(', '))) + '<br>' + offlineStatusHTML();
  } finally { if (btn) btn.disabled = false; }
}
async function removeOfflineRegions() {
  const status = document.getElementById('offlineStatus');
  const selected = offlineSelected();
  if (!selected.length) { if (status) status.textContent = t('offline_select'); return; }
  if (!window.caches) { if (status) status.textContent = t('offline_unsupported'); return; }
  const m = offlineManifest();
  const removed = selected.filter((r) => m[r]);
  const removedUrls = new Set();
  removed.forEach((r) => { (m[r].urls || []).forEach((u) => removedUrls.add(u)); delete m[r]; });
  const keep = new Set();
  Object.values(m).forEach((entry) => (entry.urls || []).forEach((u) => keep.add(u)));
  const cache = await caches.open(OFFLINE_CACHE);
  for (const url of removedUrls) { if (!keep.has(url)) await cache.delete(url); }
  saveOfflineManifest(m);
  if (status) status.innerHTML = esc(t('offline_removed').replace('{regions}', removed.map(offlineLabel).join(', ') || '—')) + '<br>' + offlineStatusHTML();
}

function adminHTML() {
  if (!adminUnlocked) {
    return '<h1 style="color:var(--blue)">' + esc(t('admin_title')) + '</h1><div class="panel"><h2>' + esc(t('login_title')) + '</h2>' +
      '<p>' + esc(t('login_text')) + '</p><div id="adminMsg"></div>' +
      (loginError ? '<div class="warn">' + esc(t(loginError)) + '</div>' : '') +
      '<form id="loginForm"><label>' + esc(t('email')) + '</label><input type="email" id="loginEmail" autocomplete="username" required>' +
      '<label>' + esc(t('password')) + '</label><input type="password" id="loginPass" autocomplete="current-password" required>' +
      '<button class="btn" type="submit" id="loginBtn">' + esc(t('sign_in')) + '</button></form></div>';
  }
  if (bioGate() && !bioUnlocked()) {
    return '<h1 style="color:var(--blue)">' + esc(t('admin_title')) + '</h1>' +
      '<div class="panel"><h2>🔒 ' + esc(t('bio_lock_title')) + '</h2><p>' + esc(t('bio_lock_text')) + '</p><div id="adminMsg"></div>' +
      '<button class="btn" id="bioUnlockBtn" type="button">' + esc(t('bio_unlock_btn')) + '</button>' +
      '<p style="margin-top:16px"><button class="btn ghost" id="bioFallbackBtn" type="button">' + esc(t('bio_fallback')) + '</button></p>' +
      '<div id="bioFallbackBox" hidden><label>' + esc(t('password')) + '</label><input type="password" id="bioPass" autocomplete="current-password">' +
      '<button class="btn danger" id="bioDisableBtn" type="button">' + esc(t('bio_disable_pw')) + '</button></div></div>';
  }
  const pendingCount = state.outbox.length;
  const tg = statTargets();
  const isOffline = typeof navigator !== 'undefined' && navigator && navigator.onLine === false;
  const syncLabel = pendingCount ? esc(t('pending_sync')) + ': ' + pendingCount
    : (isOffline ? esc(t('sync_offline')) : esc(t('synchronized')));
  const radio = (val, label) => '<label><input type="radio" name="syncmode" value="' + val + '"' + (state.syncMode === val ? ' checked' : '') + '> ' + esc(label) + '</label>';
  const editOptions = state.fish.filter((f) => f.status === 'caught' || f.status === 'pending')
    .sort((a, b) => a.gallery.localeCompare(b.gallery) || (a.num || 0) - (b.num || 0))
    .map((f) => '<option value="' + f.id + '">' + esc(f.gallery) + ' ' + (f.status === 'pending' ? '· ' + esc(t('unconfirmed')) : '#' + f.num) + ' — ' + esc(f.name_en || f.scientific) + ' (' + esc(f.scientific) + ')</option>').join('');
  /* Pending list: published pending catches (state.fish) plus any legacy
     local-only pending items (state.pending, from older versions). */
  const pendItems = state.fish.filter((f) => f.status === 'pending').concat(state.pending);
  const pendingList = pendItems.length
    ? pendItems.map((f) => '<div class="pending-item"><span><b>' + esc(primaryName(f)) + '</b> · <i>' + esc(f.scientific) + '</i><br><span class="small">' + esc([f.gallery, f.date, placeLabel(f)].filter(Boolean).join(' • ')) + '</span></span>' +
      '<span><button class="btn small" data-confirm-pending="' + f.id + '">' + esc(t('confirm_btn')) + '</button> ' +
      '<button class="btn small danger" data-delete-pending="' + f.id + '">' + esc(t('delete_btn')) + '</button></span></div>').join('')
    : '<p class="small">' + esc(t('pending_empty')) + '</p>';
  /* Guestbook moderation: messages awaiting approval (admin token read),
     plus the visit counter — Admin-only, never shown on the public site. */
  const gbPendingList = (state.guestbookPending || []).length
    ? state.guestbookPending.map((g) => '<div class="pending-item"><span><b>' + esc(g.name || t('gb_anon')) + '</b>' + (g.contact ? ' · ' + esc(g.contact) : '') + '<br><span class="small">' + esc(g.message) + '</span></span>' +
      '<span><button class="btn small" data-approve-gb="' + g.id + '">' + esc(t('gb_approve')) + '</button> ' +
      '<button class="btn small danger" data-delete-gb="' + g.id + '">' + esc(t('delete_btn')) + '</button></span></div>').join('')
    : '<p class="small">' + esc(t('gb_pending_empty')) + '</p>';
  /* Published messages: same delete button as the moderation list, so an
     approved message can be removed later if needed. */
  const gbApprovedList = (state.guestbook || []).length
    ? state.guestbook.map((g) => '<div class="pending-item"><span><b>' + esc(g.name || t('gb_anon')) + '</b>' + (g.contact ? ' · ' + esc(g.contact) : '') + '<br><span class="small">' + esc(g.message) + '</span></span>' +
      '<span><button class="btn small danger" data-delete-gb-pub="' + g.id + '">' + esc(t('delete_btn')) + '</button></span></div>').join('')
    : '';
  const tmpItems = missingTmpAll();
  const tmpList = tmpItems.length
    ? tmpItems.map((f) => '<div class="pending-item"><span><b>' + esc(codeBadge(f)) + ' · ' + esc(primaryName(f)) + '</b>' + (f.scientific ? ' · <i>' + esc(f.scientific) + '</i>' : '') + '<br><span class="small">' + esc((f.regions || []).join(', ')) + '</span></span>' +
      '<span><select data-convert-tier="' + f.id + '"><option>Qc</option><option selected>Rt</option><option>V</option></select> ' +
      '<input type="number" min="1" style="width:64px" data-convert-num="' + f.id + '" placeholder="#"> ' +
      '<button class="btn small" data-convert-tmp="' + f.id + '">' + esc(t('tmp_convert')) + '</button> ' +
      '<button class="btn small danger" data-delete-tmp="' + f.id + '">' + esc(t('delete_btn')) + '</button></span></div>').join('')
    : '<p class="small">' + esc(t('tmp_empty')) + '</p>';
  const todoCount = pendItems.length + (state.guestbookPending || []).length + tmpItems.length;
  const panel = (id, title, body, open) =>
    '<div class="panel" id="adm-' + id + '"><div class="panel-head"><h3>' + title + '</h3>' +
    '<button class="show-btn" type="button" data-toggle-panel="adm-' + id + '-body">' + esc(t(open ? 'adm_hide' : 'adm_show')) + '</button></div>' +
    '<div id="adm-' + id + '-body"' + (open ? '' : ' hidden') + '>' + body + '</div></div>';
  const backupShort = state.lastBackup ? new Date(state.lastBackup).toLocaleDateString(lang === 'fr' ? 'fr-CA' : 'en-CA') : '—';
  const summary = '<div class="admin-summary"><span>' + syncLabel + '</span>' +
    '<span class="neutral">' + esc(t('adm_backup')) + ' : ' + esc(backupShort) + (backupDue() ? ' ●' : '') + '</span>' +
    '<span class="neutral">' + esc(t('adm_todo_count')) + ' : ' + todoCount + '</span>' +
    '<span class="neutral">' + esc(t('adm_visits')) + ' : ' + (typeof state.visits === 'number' ? state.visits : '—') + '</span>' +
    '<span class="neutral">' + esc(APP_VERSION) + '</span>' + '<span class="neutral">' + esc(t('adm_data')) + ' : ' + esc(DATA_DATE) + '</span></div>';
  const navBtn = (id, label) => '<button type="button" data-admin-nav="adm-' + id + '">' + esc(label) + '</button>';
  const adminNav = '<div class="admin-nav">' + navBtn('todo', t('adm_todo')) + navBtn('fish', t('adm_fish')) + navBtn('tmp', t('adm_tmp')) +
    navBtn('offline', t('offline_title')) + navBtn('trash', t('adm_trash')) + navBtn('data', t('adm_data')) + navBtn('health', t('adm_health')) + navBtn('settings', t('adm_settings')) + navBtn('security', t('adm_security')) + '</div>';
  const todoBody =
    '<h3 style="margin-top:14px">' + esc(t('pending_title')) + ' (' + pendItems.length + ')</h3>' + pendingList +
    '<h3 style="margin-top:14px">📖 ' + esc(t('gb_pending_title')) + ' (' + (state.guestbookPending || []).length + ')</h3>' + gbPendingList +
    '<h3 style="margin-top:14px">' + esc(t('tmp_list')) + ' (' + tmpItems.length + ')</h3>' + tmpList +
    '<h3 style="margin-top:14px">' + esc(t('gb_approved_count')) + ' (' + (state.guestbook || []).length + ')</h3>' + gbApprovedList;
  const uniqVals = (vals) => [...new Set(vals.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const dataList = (id, vals) => '<datalist id="' + id + '">' + uniqVals(vals).map((v) => '<option value="' + esc(v) + '">').join('') + '</datalist>';
  const familyList = dataList('familyList', state.fish.map((f) => f.family));
  const countryList = dataList('countryList', state.fish.flatMap((f) => f.countries || [f.country]));
  const placeList = dataList('placeList', state.fish.map((f) => f.place).concat(REGIONS));
  const fishBody =
    '<label>' + esc(t('edit_existing')) + '</label><input type="search" id="editSearch" placeholder="' + esc(t('edit_search_ph')) + '"><div id="editResults"></div><select id="editSelect" style="margin-top:6px"><option value="">' + esc(t('choose_fish')) + '</option>' + editOptions + '</select>' +
    '<form id="fishForm"><h3 class="form-subhead">' + esc(lang === 'fr' ? 'Identité' : 'Identity') + '</h3><div class="form-grid">' +
    '<div><label>' + esc(t('f_en')) + ' *</label><input id="af_en" required></div>' +
    '<div><label>' + esc(t('f_fr')) + '</label><input id="af_fr"></div>' +
    '<div><label>' + esc(t('f_sci')) + ' *</label><input id="af_sci" required></div>' +
    '<div><label>' + esc(t('f_family')) + '</label><input id="af_family" list="familyList" required></div>' +
    '<div><label>' + esc(t('f_local')) + '</label><input id="af_local"></div>' +
    '<div><label><input type="checkbox" id="af_endemic" style="width:auto;vertical-align:middle"> ' + esc(t('f_endemic')) + '</label><div class="small">' + esc(t('endemic_hint')) + '</div></div>' +
    '</div><h3 class="form-subhead">' + esc(t('capture')) + '</h3><div class="form-grid">' +
    '<div><label>' + esc(t('f_gallery')) + '</label><select id="af_gallery"><option value="main">Main species</option><option value="subspecies">Subspecies and variants</option><option value="hybrids">Hybrids</option></select></div>' +
    "<div><label>" + esc(lang === 'fr' ? 'Désignation (sous-espèces/variants)' : 'Designation (subspecies/variants)') + '</label><select id="af_designation"><option value="variant">Variant</option><option value="subspecies">Subspecies</option></select></div>' + '<div><label>' + esc(t('f_water')) + '</label><select id="af_water"><option>Freshwater</option><option>Saltwater</option><option>Variant</option></select></div>' +
    '<div><label>' + esc(t('f_date')) + '</label><input type="date" id="af_date" value="' + todayLocalISO() + '"></div>' +
    '<div><label>' + esc(t('f_status')) + '</label><select id="af_status"><option value="pending">' + esc(t('st_pending')) + '</option><option value="caught">' + esc(t('st_caught')) + '</option></select></div>' +
    '<div><label>' + esc(t('f_country')) + '</label><input id="af_country" list="countryList" placeholder="Canada"></div>' +
    '<div><label>' + esc(t('f_place')) + '</label><input id="af_place" list="placeList" placeholder="Québec"></div>' +
    '<div><label>' + esc(t('f_inat')) + '</label><input id="af_inat" type="url" placeholder="https://www.inaturalist.org/observations/…"></div>' +
    '</div>' +
    '<div id="numRow" hidden><label>' + esc(t('f_num')) + '</label><input type="number" id="af_num" min="1"></div>' +
    '<h3 class="form-subhead">' + esc(lang === 'fr' ? 'Photo et notes' : 'Photo and notes') + '</h3>' +
    '<label>' + esc(t('f_notes')) + '</label><textarea id="af_notes"></textarea>' +
    '<label>' + esc(t('f_photo')) + '</label><input type="file" id="af_photo" accept="image/*">' +
    '<div class="cropbox" id="cropBox" hidden><p class="small">' + esc(t('crop_hint')) + '</p>' +
    '<canvas id="cropCanvas" width="480" height="360"></canvas>' +
    '<label>Zoom <input type="range" id="cropZoom" min="1" max="3" step="0.05" value="1" style="width:200px;vertical-align:middle"></label>' +
    '<button type="button" class="btn small" id="cropApply">' + esc(t('apply_crop')) + '</button> ' +
    '<button type="button" class="btn small ghost" id="cropSkip">' + esc(t('skip_crop')) + '</button></div>' +
    '<div id="photoPreview" style="margin-top:10px"></div>' +
    '<button class="btn" type="submit" id="saveBtn">' + esc(t('save')) + '</button> ' +
    '<button class="btn ghost" type="button" id="cancelEdit" hidden>' + esc(t('cancel_edit')) + '</button>' +
    '<div class="danger-zone" id="deleteZone" hidden>' +
    '<button class="btn danger-outline" type="button" id="deleteFishBtn">' + esc(t('del_btn')) + '</button>' +
    '<div class="danger-box" id="deleteConfirm" hidden>' +
    '<p style="margin:0 0 6px"><b>' + esc(t('del_intro')) + '</b></p>' +
    '<p style="margin:0 0 6px" id="deleteFishName"></p>' +
    '<p class="small" style="margin:0">' + esc(t('del_consequence')) + '</p>' +
    '<label for="deleteCode">' + esc(t('del_type_label')) + '</label>' +
    '<input id="deleteCode" inputmode="numeric" autocomplete="off" style="max-width:160px">' +
    '<button class="btn danger" type="button" id="deleteFinalBtn" disabled>' + esc(t('del_final')) + '</button> ' +
    '<button class="btn ghost" type="button" id="deleteCancelBtn">' + esc(t('del_cancel')) + '</button>' +
    '</div></div></form>' + familyList + countryList + placeList;
  const regionOptions = REGIONS.map((r) => '<option value="' + esc(r) + '">').join('');
  const tmpBody =
    '<p>' + esc(t('tmp_text')) + '</p><form id="tmpForm"><div class="form-grid">' +
    '<div><label>' + esc(t('f_en')) + '</label><input id="tmp_en"></div>' +
    '<div><label>' + esc(t('f_fr')) + '</label><input id="tmp_fr"></div>' +
    '<div><label>' + esc(t('f_sci')) + '</label><input id="tmp_sci"></div>' +
    '<div><label>' + esc(t('f_family')) + '</label><input id="tmp_family" list="familyList"></div>' +
    '<div><label>' + esc(t('f_local')) + '</label><input id="tmp_local"></div>' +
    '<div><label>' + esc(t('tmp_region')) + '</label><input id="tmp_region" list="tmpRegions"><datalist id="tmpRegions">' + regionOptions + '</datalist></div>' +
    '<div><label>' + esc(t('f_water')) + '</label><select id="tmp_water"><option>Freshwater</option><option>Saltwater</option></select></div>' +
    '</div><label>' + esc(t('tmp_notes')) + '</label><textarea id="tmp_notes"></textarea>' +
    '<label>' + esc(t('tmp_photo')) + '</label><input type="file" id="tmp_photo" accept="image/*"><div class="small" id="tmpPhotoInfo"></div>' +
    '<button class="btn" type="submit">' + esc(t('tmp_add')) + '</button></form>';
  const trashItems = state.trash || [];
  const trashBody = '<p>' + esc(t('trash_text')) + '</p>' + (trashItems.length
    ? trashItems.map((x) => { const left = Math.max(0, 30 - Math.floor((Date.now() - new Date(x.deleted_at).getTime()) / 86400000));
        return '<div class="pending-item"><span><b>' + esc(x.label || x.kind) + '</b><br><span class="small">' + esc(new Date(x.deleted_at).toLocaleDateString(lang === 'fr' ? 'fr-CA' : 'en-CA')) + ' · ' + left + ' ' + esc(t('trash_left')) + '</span></span>' +
        '<span><button class="btn small" data-restore-trash="' + x.id + '">' + esc(t('trash_restore')) + '</button> ' +
        '<button class="btn small danger" data-purge-trash="' + x.id + '">' + esc(t('trash_erase')) + '</button></span></div>'; }).join('')
    : '<p class="small">' + esc(t('trash_empty')) + '</p>');
  const healthBody = (() => {
    const caughtAll = state.fish.filter((f) => ['main','subspecies','hybrids'].includes(f.gallery));
    const missAll = state.fish.filter((f) => String(f.gallery).startsWith('missing'));
    const sciCount = {}; state.fish.filter((f) => f.gallery !== 'subspecies').forEach((f) => { const k = norm(f.scientific || ''); if (k) sciCount[k] = (sciCount[k] || 0) + 1; });
    const numCount = {}; caughtAll.forEach((f) => { const k = f.gallery + ':' + f.num; numCount[k] = (numCount[k] || 0) + 1; });
    const rows = [
      ['health_no_photo', caughtAll.filter((f) => !f.photo).length],
      ['health_no_inat', caughtAll.filter((f) => !f.inaturalist).length],
      ['health_no_date', caughtAll.filter((f) => !f.date).length],
      ['health_no_family', state.fish.filter((f) => !f.family).length],
      ['health_no_drawing', missAll.filter((f) => !f.photo).length],
      ['health_dup_sci', Object.values(sciCount).filter((n) => n > 1).length],
      ['health_dup_num', Object.values(numCount).filter((n) => n > 1).length]
    ];
    const issues = rows.filter((r) => r[1] > 0 && r[0] !== 'health_no_drawing');
    return (issues.length ? '' : '<p>✅ ' + esc(t('health_ok')) + '</p>') +
      rows.map((r) => '<div class="pending-item"><span>' + esc(t(r[0])) + '</span><b>' + r[1] + '</b></div>').join('') + '<p style="margin-top:12px"><button class="btn ghost" id="inatCheckBtn">' + esc(t('health_inat_check')) + '</button></p><div id="inatCheckResult" class="small"></div>';
  })();
  const dataBody =
    '<h3 style="margin-top:14px">' + esc(t('sync_status')) + '</h3>' +
    '<span class="syncdot' + (pendingCount ? ' pending' : '') + '">' + syncLabel + '</span>' +
    (state.syncError ? '<div class="warn" style="margin-top:10px">' + esc(t('sync_error')) + '<br><span class="small">' + esc(state.syncError.message || '') + (state.syncError.at ? ' · ' + esc(new Date(state.syncError.at).toLocaleString()) : '') + '</span></div>' : '') + outboxDiagHTML() +
    '<h3 style="margin-top:18px">' + esc(t('data_control')) + '</h3><div class="radio-row">' +
    radio('blocked', t('sync_blocked')) + radio('wifi', t('sync_wifi')) + radio('both', t('sync_both')) + '</div>' +
    '<button class="btn ghost" id="syncNow">' + esc(t('sync_now')) + '</button> ' +
    '<button class="btn ghost" id="backupBtn">' + esc(t('backup_btn')) + '</button>' +
    '<div class="small" id="backupInfo" style="margin-top:8px">' + backupInfoHTML() + '</div>' +
    '<h3 style="margin-top:18px">' + esc(t('data_source')) + '</h3><p>' + esc(t(state.dataSource === 'live' ? 'source_live' : state.dataSource === 'bundled' ? 'source_bundled' : 'source_cache')) + '</p>' +
    '<button class="btn ghost" id="refreshBtn">' + esc(t('refresh_btn')) + '</button>';
  const settingsBody =
    '<h3 style="margin-top:14px">' + esc(t('goals_title')) + '</h3><div class="form-grid">' +
    '<div><label>' + esc(t('goal_life_target')) + '</label><input type="number" id="goalLife" min="1" value="' + tg.lifelist + '"></div>' +
    '<div><label>' + esc(t('goal_qc_target')) + '</label><input type="number" id="goalQcTarget" min="1" value="' + tg.qcTarget + '"></div>' +
    '</div><p class="small">' + esc(t('goals_note')) + '</p>' +
    '<button class="btn" id="goalsSaveBtn" type="button">' + esc(t('save_btn')) + '</button>';
  const securityBody =
    '<h3 style="margin-top:14px">' + esc(t('signed_in_as')) + '</h3><p>' + esc(session ? session.email || '' : '') + '</p>' +
    '<button class="btn ghost" id="signOutBtn">' + esc(t('sign_out')) + '</button>' +
    '<h3 style="margin-top:18px">' + esc(t('bio_panel_title')) + '</h3>' +
    (bioGate()
      ? '<p>' + esc(t('bio_on_text')) + '</p><button class="btn ghost" id="bioOffBtn" type="button">' + esc(t('bio_turn_off')) + '</button>'
      : bioAvailable
        ? '<p>' + esc(t('bio_off_text')) + '</p><button class="btn ghost" id="bioOnBtn" type="button">' + esc(t('bio_turn_on')) + '</button>'
        : '<p class="small">' + esc(t('bio_unavailable')) + '</p>');
  return '<h1 style="color:var(--blue)">' + esc(t('admin_title')) + '</h1><div id="adminMsg"></div>' + summary + adminNav +
    panel('todo', esc(t('adm_todo')) + ' (' + todoCount + ')', todoBody, true) +
    '<div class="panel" id="adm-fish"><div class="panel-head"><h3 id="formTitle">' + esc(t('add_title')) + '</h3>' +
    '<button class="show-btn" type="button" data-toggle-panel="adm-fish-body">' + esc(t('adm_hide')) + '</button></div>' +
    '<div id="adm-fish-body">' + fishBody + '</div></div>' +
    panel('tmp', esc(t('tmp_title')), tmpBody, false) +
    offlinePanelHTML() +
    panel('data', esc(t('adm_data')), dataBody, !!(pendingCount || state.syncError)) +
    panel('health', esc(t('adm_health')), healthBody, false) +
    panel('settings', esc(t('adm_settings')), settingsBody, false) +
    panel('trash', esc(t('adm_trash')) + ' (' + trashItems.length + ')', trashBody, false) +
    panel('security', esc(t('adm_security')), securityBody, false);
}
function adminMsg(html, ok) { const m = $('#adminMsg'); if (m) m.innerHTML = '<div class="' + (ok ? 'ok' : 'warn') + '">' + html + '</div>'; }

/* crop state */
let cropImg = null, cropOrig = null, cropZoom = 1, cropX = 0, cropY = 0, cropDrag = null;
/* Photos stored by the app are always a lightened copy: max dimension
   1600 px, JPEG ~0.85. The original stays untouched in the phone gallery.
   Every path into formPhoto (attach at pick time, crop Apply, crop Skip)
   goes through the same helper, so a full-resolution original can never
   end up in formPhoto — a multi-MB dataURL is what used to overflow the
   persisted state and silently take the photo (and the queued write)
   down with it. */
const PHOTO_MAX_DIM = 1600;
const PHOTO_JPEG_QUALITY = 0.85;
function setFormPhotoFromImage(source) {
  const srcW = source ? (source.naturalWidth || source.width || 0) : 0;
  const srcH = source ? (source.naturalHeight || source.height || 0) : 0;
  if (!source || !srcW || !srcH) { formPhoto = null; showPhotoPreview(); return; }
  const scale = Math.min(1, PHOTO_MAX_DIM / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) { formPhoto = null; showPhotoPreview(); return; }
  ctx.drawImage(source, 0, 0, w, h);
  formPhoto = canvas.toDataURL('image/jpeg', PHOTO_JPEG_QUALITY);
  showPhotoPreview();
}
function drawCrop() {
  const cv = $('#cropCanvas'); if (!cv || !cropImg) return;
  const ctx = cv.getContext('2d'); const W = cv.width, H = cv.height;
  ctx.fillStyle = '#eef4fc'; ctx.fillRect(0, 0, W, H);
  const base = Math.max(W / cropImg.width, H / cropImg.height);
  const s = base * cropZoom, w = cropImg.width * s, h = cropImg.height * s;
  ctx.drawImage(cropImg, (W - w) / 2 + cropX, (H - h) / 2 + cropY, w, h);
}
function wireCrop() {
  const input = $('#af_photo'); if (!input) return;
  input.addEventListener('change', () => {
    const file = input.files && input.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      cropOrig = reader.result;
      const img = new Image();
      img.onload = () => {
        cropImg = img; cropZoom = 1; cropX = 0; cropY = 0; $('#cropBox').hidden = false; const z = $('#cropZoom'); if (z) z.value = 1; drawCrop();
        /* Invariant: a picked photo is attached immediately; cropping
           only refines it. The downscaled full image becomes formPhoto
           (and the preview) as soon as the pick loads, so saving the
           form without ever touching Apply/Skip can no longer lose the
           photo silently — that exact sequence cost the owner his photo
           twice. Picking a new photo while editing likewise replaces
           the old formPhoto right here. Cancelling the picker fires no
           change event (or no file), so nothing is touched then. */
        setFormPhotoFromImage(cropImg);
      };
      img.src = cropOrig;
    };
    reader.readAsDataURL(file);
  });
  const cv = $('#cropCanvas');
  if (cv) {
    cv.addEventListener('pointerdown', (e) => { cropDrag = { x: e.clientX, y: e.clientY, cx: cropX, cy: cropY }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => { if (!cropDrag) return; cropX = cropDrag.cx + (e.clientX - cropDrag.x); cropY = cropDrag.cy + (e.clientY - cropDrag.y); drawCrop(); });
    cv.addEventListener('pointerup', () => { cropDrag = null; });
  }
  const z = $('#cropZoom'); if (z) z.addEventListener('input', () => { cropZoom = parseFloat(z.value); drawCrop(); });
  /* Apply REPLACES the pick-time attachment with the cropped version
     (the crop canvas is 480x360, already under the cap — the helper
     re-encodes it unchanged in size). Skip KEEPS the full image that was
     attached at pick time; re-applying the helper to cropImg produces
     exactly that same attachment, so the button stays consistent and
     harmless if the pick-time attach was somehow skipped. */
  const ap = $('#cropApply'); if (ap) ap.addEventListener('click', () => { setFormPhotoFromImage($('#cropCanvas')); });
  const sk = $('#cropSkip'); if (sk) sk.addEventListener('click', () => { setFormPhotoFromImage(cropImg); });
}
function showPhotoPreview() {
  const p = $('#photoPreview'); if (!p) return;
  p.innerHTML = formPhoto ? '<span class="small">' + esc(t('photo_ready')) + '</span><br><img src="' + formPhoto + '" style="width:140px;border-radius:10px;margin-top:6px" alt="">' : '';
}
function fillForm(f) {
  $('#af_en').value = f.name_en || ''; $('#af_fr').value = f.name_fr || ''; $('#af_sci').value = f.scientific || '';
  $('#af_family').value = f.family || ''; const al = $('#af_local'); if (al) al.value = f.local || '';
  const ae = $('#af_endemic'); if (ae) ae.checked = !!(f.endemic || isKnownEndemic(f.scientific));
  $('#af_date').value = f.date || ''; $('#af_country').value = f.country || '';
  $('#af_place').value = f.place || ''; $('#af_inat').value = f.inaturalist || ''; $('#af_notes').value = f.notes || '';
  const g = $('#af_gallery'); if (g && ['main', 'subspecies', 'hybrids'].includes(f.gallery)) g.value = f.gallery;
  const ad = $('#af_designation'); if (ad) ad.value = designationOf(f) || 'variant';
  const w = $('#af_water'); const wv = f.gallery === 'subspecies' ? (f.water || 'Freshwater') : f.category;
  if (w && wv) [...w.options].forEach((o) => { if (o.value === wv) w.value = wv; });
  formPhoto = f.photo || null; showPhotoPreview();
}
function startTransfer(id) {
  const fromSwPage = route.name === 'gallery' && route.gallery === 'missing_sw';
  transferFromId = id; editId = null; go({ name: 'admin' });
  const f = state.fish.find((x) => x.id === id);
  if (f && $('#fishForm')) { fillForm(f); if (fromSwPage || f.gallery === 'missing_sw') $('#af_water').value = 'Saltwater'; if (!$('#af_date').value) $('#af_date').value = todayLocalISO(); $('#af_gallery').value = 'main'; $('#af_status').value = 'caught'; $('#formTitle').textContent = t('transfer') + ' — ' + primaryName(f); }
}
function wireAdmin() {
  const icb = document.getElementById('inatCheckBtn');
  const runInatCheck = async () => {
    const out = document.getElementById('inatCheckResult'); out.textContent = t('health_inat_checking');
    const caught = state.fish.filter((f) => ['main','subspecies','hybrids'].includes(f.gallery) && f.inaturalist);
    const items = caught.map((f) => { const m = String(f.inaturalist).match(/observations\/(\d+)/); return { f, id: m ? m[1] : null }; });
    const bad = items.filter((x) => !x.id).map((x) => '#' + x.f.num + ' ' + x.f.scientific);
    try {
      const ids = items.filter((x) => x.id).map((x) => x.id);
      const found = {};
      for (let i = 0; i < ids.length; i += 30) {
        const r = await fetch('https://api.inaturalist.org/v1/observations/' + ids.slice(i, i + 30).join(','));
        const j = await r.json(); (j.results || []).forEach((o) => { found[o.id] = o; });
      }
      items.filter((x) => x.id).forEach((x) => {
        const o = found[x.id];
        if (!o) { bad.push('#' + x.f.num + ' ' + x.f.scientific); return; }
        const tn = norm((o.taxon && o.taxon.name) || ''), sn = norm(x.f.scientific || '');
        if (tn && sn && tn !== sn && !sn.startsWith(tn) && !tn.startsWith(sn)) bad.push('#' + x.f.num + ' ' + x.f.scientific + ' → ' + o.taxon.name);
      });
      let taxaLine='';
      try { const tids=[...new Set(Object.values(INAT_TAXA).concat(Object.values(INAT_TAXA_SW)))]; const tfound={};
        for(let i=0;i<tids.length;i+=30){const r=await fetch('https://api.inaturalist.org/v1/taxa/'+tids.slice(i,i+30).join(','));const j=await r.json();(j.results||[]).forEach(x=>{tfound[x.id]=x;});}
        const tbad=tids.filter(id=>!tfound[id]||tfound[id].is_active===false);
        taxaLine='<br>'+(tbad.length?'⚠️ Taxons Manquants à vérifier ('+tbad.length+'): '+tbad.join(', '):'✅ Taxons Manquants : tout est beau ('+tids.length+')');
      } catch(e2){ taxaLine='<br>⚠️ Taxons : '+esc(e2.message); }
      out.innerHTML = (bad.length ? '⚠️ ' + esc(t('health_inat_bad')) + ' (' + bad.length + ')<br>' + bad.map(esc).join('<br>') : '✅ ' + esc(t('health_inat_ok')) + ' (' + caught.length + ')') + taxaLine;
    } catch (e) { out.textContent = '⚠️ ' + e.message; }
    try { localStorage.setItem('ozbakInatCheck', JSON.stringify({ at: Date.now(), html: out.innerHTML })); } catch (e) {}
  };
  if (icb) icb.addEventListener('click', runInatCheck);
  try { const saved = JSON.parse(localStorage.getItem('ozbakInatCheck') || 'null');
    const out0 = document.getElementById('inatCheckResult');
    if (saved && out0) out0.innerHTML = '<div>' + (state.lang === 'fr' ? 'Dernier contrôle : ' : 'Last check: ') + esc(new Date(saved.at).toLocaleDateString(state.lang === 'fr' ? 'fr-CA' : 'en-CA')) + '</div>' + saved.html;
    if (icb && (!saved || Date.now() - saved.at > 86400000) && navigator.onLine) runInatCheck();
  } catch (e) {}

  const loginForm = $('#loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#loginBtn'); if (btn) btn.disabled = true;
      const ok = await sbSignIn($('#loginEmail').value.trim(), $('#loginPass').value);
      if (ok) { loginError = ''; try { await refreshDataset(); saveState(); } catch (e) {} }
      render();
      if (ok) processOutbox(false);
    });
    return;
  }
  const bioUnlockBtn = $('#bioUnlockBtn');
  if (bioUnlockBtn) {
    bioUnlockBtn.addEventListener('click', async () => {
      bioUnlockBtn.disabled = true;
      try { await bioUnlock(); render(); }
      catch (e) { adminMsg(esc(t('bio_failed')), false); bioUnlockBtn.disabled = false; }
    });
    $('#bioFallbackBtn').addEventListener('click', () => { $('#bioFallbackBox').hidden = false; });
    $('#bioDisableBtn').addEventListener('click', async () => {
      const ok = await sbSignIn(session ? session.email || '' : '', $('#bioPass').value);
      if (ok) { bioDisable(); render(); }
      else adminMsg(esc(t('login_failed')), false);
    });
    return;
  }
  const bioOnBtn = $('#bioOnBtn');
  if (bioOnBtn) bioOnBtn.addEventListener('click', async () => { try { await bioRegister(); render(); } catch (e) { adminMsg(esc(t('bio_failed')), false); } });
  const bioOffBtn = $('#bioOffBtn');
  if (bioOffBtn) bioOffBtn.addEventListener('click', () => { bioDisable(); render(); });
  document.querySelectorAll('[data-toggle-panel]').forEach((b) => b.addEventListener('click', () => {
    const el = document.getElementById(b.getAttribute('data-toggle-panel'));
    if (!el) return;
    el.hidden = !el.hidden;
    b.textContent = t(el.hidden ? 'adm_show' : 'adm_hide');
  }));
  document.querySelectorAll('[data-admin-nav]').forEach((b) => b.addEventListener('click', () => {
    const panelEl = document.getElementById(b.getAttribute('data-admin-nav'));
    if (!panelEl) return;
    const body = panelEl.querySelector('[id$="-body"]');
    if (body && body.hidden) {
      body.hidden = false;
      const btn = panelEl.querySelector('[data-toggle-panel]');
      if (btn) btn.textContent = t('adm_hide');
    }
    panelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  const editSearch = $('#editSearch');
  if (editSearch) {
    const sel0 = $('#editSelect');
    const allEditOptions = [...sel0.options].map((o) => ({ value: o.value, text: o.textContent }));
    editSearch.addEventListener('input', () => {
      const q = norm(editSearch.value);
      const sel = $('#editSelect');
      const keep = sel.value;
      sel.innerHTML = allEditOptions
        .filter((o, i) => i === 0 || !q || norm(o.text).includes(q))
        .map((o) => '<option value="' + esc(o.value) + '">' + esc(o.text) + '</option>').join('');
      if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
      const box = $('#editResults');
      if (box) {
        const matches = q ? allEditOptions.filter((o, i) => i > 0 && norm(o.text).includes(q)).slice(0, 12) : [];
        box.innerHTML = matches.map((o) => '<button type="button" class="btn ghost" data-edit-pick="' + esc(o.value) + '" style="display:block;width:100%;text-align:left;margin-top:4px">' + esc(o.text) + '</button>').join('');
        box.querySelectorAll('[data-edit-pick]').forEach((b) => b.addEventListener('click', () => {
          sel.value = b.getAttribute('data-edit-pick');
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          box.innerHTML = '';
        }));
      }
    });
  }
  tmpPhotoDataUrl = null;
  const tmpPhotoInput = $('#tmp_photo');
  if (tmpPhotoInput) tmpPhotoInput.addEventListener('change', () => {
    const file = tmpPhotoInput.files && tmpPhotoInput.files[0];
    const info = $('#tmpPhotoInfo');
    if (!file) { tmpPhotoDataUrl = null; if (info) info.textContent = ''; return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * scale));
      cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      tmpPhotoDataUrl = cv.toDataURL('image/jpeg', 0.85);
      if (info) info.textContent = t('photo_ready');
      URL.revokeObjectURL(url);
    };
    img.onerror = () => { tmpPhotoDataUrl = null; URL.revokeObjectURL(url); };
    img.src = url;
  });
  const tmpForm = $('#tmpForm');
  if (tmpForm) tmpForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameEn = $('#tmp_en').value.trim(), nameFr = $('#tmp_fr').value.trim(), sci = $('#tmp_sci').value.trim();
    if (!nameEn && !nameFr && !sci) { adminMsg(esc(t('tmp_required')), false); return; }
    if (sci) {
      const dup = state.fish.concat(state.pending).find((x) => norm(x.scientific) === norm(sci));
      if (dup && !confirm(t('dup_title') + ' — ' + t('dup_msg') + (dup.status === 'missing' ? codeBadge(dup) + ' ' : '') + primaryName(dup) + ' (' + dup.scientific + '). ' + t('dup_ask'))) return;
    }
    const region = $('#tmp_region').value.trim();
    const regions = region ? [region] : [];
    const countries = countriesFor(regions);
    const water = $('#tmp_water').value;
    const code = missingTmpAll().reduce((m, f) => Math.max(m, parseInt(f.quest, 10) || 0), 0) + 1;
    const nf = {
      id: 'local-tmp-' + Date.now(), dbId: null, num: null, quest: String(code), gallery: 'missing_tmp',
      category: water, water, name_en: nameEn, name_fr: nameFr, local: $('#tmp_local').value.trim(), scientific: sci,
      family: $('#tmp_family').value.trim(), date: '', country: countries[0] || '', countries, place: '',
      notes: $('#tmp_notes').value.trim(), photo: tmpPhotoDataUrl, inaturalist: '', status: 'missing', priority: false, prioritySw: false, prioritySwOrder: null,
      suggested_place: '', when: '', regions
    };
    state.fish.push(nf);
    queueOp({ kind: 'insertTmp', localId: nf.id, insertedDbId: null, photoDataUrl: tmpPhotoDataUrl, payload: {
      tmp_code: code, scientific_name: sci || null, family: nf.family || null,
      name_fr: nameFr || null, name_en: nameEn || null, local_name: nf.local || null, regions: region || null,
      water_type: water, notes: nf.notes || null, photo: null
    } });
    saveState(); render();
    adminMsg(esc(t('tmp_saved')) + 'Tmp ' + code, true);
  });
  document.querySelectorAll('[data-delete-tmp]').forEach((b) => b.addEventListener('click', () => {
    const f = state.fish.find((x) => x.id === b.getAttribute('data-delete-tmp'));
    if (!f) return;
    state.fish = state.fish.filter((x) => x.id !== f.id);
    if (f.dbId) queueOp({ kind: 'trashDelete', table: 'missing_tmp', dbId: f.dbId, label: codeBadge(f) + ' · ' + primaryName(f), payload: { tmp_code: parseInt(f.quest, 10), scientific_name: f.scientific || null, family: f.family || null, name_fr: f.name_fr || null, name_en: f.name_en || null, local_name: f.local || null, regions: (f.regions || []).join(', ') || null, water_type: f.water || 'Freshwater', notes: f.notes || null, photo: f.photo || null }, trashId: null });
    else state.outbox = state.outbox.filter((o) => !(o.kind === 'insertTmp' && o.localId === f.id));
    saveState(); render();
  }));
  document.querySelectorAll('[data-convert-tmp]').forEach((b) => b.addEventListener('click', () => {
    const f = state.fish.find((x) => x.id === b.getAttribute('data-convert-tmp'));
    if (!f) return;
    const tier = document.querySelector('[data-convert-tier="' + f.id + '"]').value;
    const num = parseInt(document.querySelector('[data-convert-num="' + f.id + '"]').value, 10);
    if (!num || num < 1) { alert(t('tmp_convert') + ' : # ?'); return; }
    const exists = state.fish.some((x) => x.status === 'missing' && codeTier(x) === tier && parseInt(String(x.quest).replace(/^(Tmp|Qc|Rt|V)\s*/i, ''), 10) === num);
    if (exists) { alert(tier + ' ' + num + ' — ' + t('dup_title')); return; }
    if (!confirm(codeBadge(f) + ' → ' + tier + ' ' + num + ' ?')) return;
    const regions = (f.regions || []).join(', ');
    let table, payload, gallery;
    if (tier === 'Qc') { table = 'missing_species'; gallery = 'missing';
      payload = { english_name: f.name_en || '', french_name: '[' + num + '] ' + (f.name_fr || ''), scientific_name: f.scientific || '', family: f.family || '', regions, notes: f.notes || '', image_url: f.photo || null, local_name: f.local || null, is_priority: false };
    } else if (tier === 'Rt') { table = 'missing_rt'; gallery = 'missing_rt';
      payload = { rt_code: num, name_en: f.name_en || '', name_fr: f.name_fr || '', scientific_name: f.scientific || '', family: f.family || '', regions, notes: f.notes || '', photo: f.photo || null, local_name: f.local || null, is_endemic: false, is_priority: false };
    } else { table = 'missing_v'; gallery = 'missing_v';
      payload = { v_code: num, name_en: f.name_en || '', name_fr: f.name_fr || '', scientific_name: f.scientific || '', family: f.family || '', regions, notes: f.notes || '', photo: f.photo || null, local_name: f.local || null, is_endemic: false, is_priority: false };
    }
    const tmpDbId = f.dbId || null;
    if (!tmpDbId) state.outbox = state.outbox.filter((o) => !(o.kind === 'insertTmp' && o.localId === f.id));
    f.gallery = gallery; f.quest = String(num); f.dbId = null; f.priority = false; f.prioritySw = false; f.prioritySwOrder = null;
    queueOp({ kind: 'convertTmp', table, payload, tmpDbId, insertedDbId: null });
    saveState(); render();
  }));
  document.querySelectorAll('input[name=syncmode]').forEach((r) => r.addEventListener('change', () => { state.syncMode = r.value; saveState(); processOutbox(false); }));
  $('#backupBtn').addEventListener('click', () => doBackup($('#backupBtn')));
  const offPrep = $('#offlinePrepareBtn'); if (offPrep) offPrep.addEventListener('click', prepareOfflineRegions);
  const offRem = $('#offlineRemoveBtn'); if (offRem) offRem.addEventListener('click', removeOfflineRegions);
  const goalsSaveBtn = $('#goalsSaveBtn');
  if (goalsSaveBtn) goalsSaveBtn.addEventListener('click', () => {
    const v = (id, dflt) => { const n = parseInt((document.getElementById(id) || {}).value, 10); return Number.isFinite(n) && n > 0 ? n : dflt; };
    state.statTargets = { lifelist: v('goalLife', 75), qcTarget: v('goalQcTarget', 117) };
    state.outbox.push({ kind: 'targetsMark', value: state.statTargets });
    saveState(); processOutbox(false);
    adminMsg(esc(t('goals_saved')), true);
  });
  $('#syncNow').addEventListener('click', async () => {
    await processOutbox(true); // deliberate manual action: forces an attempt even when sync is "blocked"
    if (!state.outbox.length) adminMsg(esc(t('sync_done_msg')), true);
    else adminMsg(esc(t('sync_queued_msg')));
  });
  $('#signOutBtn').addEventListener('click', () => { sbSignOut(); render(); });
  $('#refreshBtn').addEventListener('click', async () => { try { await refreshDataset(); saveState(); } catch (e) {} render(); });
  document.querySelectorAll('[data-confirm-pending]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-confirm-pending');
    const li = state.pending.findIndex((x) => x.id === id);
    if (li >= 0) { /* legacy local-only pending item: the old path */
      const f = state.pending.splice(li, 1)[0];
      f.status = 'caught'; f.num = nextNum(f.gallery); state.fish.push(f);
      queueInsert(f, { transferDbId: f.transferDbId || null, transferTable: f.transferTable || 'missing_species' }); delete f.transferDbId; delete f.transferTable;
      saveState(); render();
      adminMsg(esc(t('saved_caught')) + f.num, true);
      return;
    }
    const f = state.fish.find((x) => x.id === id && x.status === 'pending');
    if (!f) return;
    /* Never queue the same confirmation twice: a failed confirm stays
       queued (and the fish comes back as pending from the server), so a
       second click would only add a duplicate that inserts the same
       number twice. */
    if (f.dbId && state.outbox.some((o) => o.kind === 'confirmPending' && o.dbId === f.dbId)) { adminMsg(esc(t('confirm_queued')), false); return; }
    f.status = 'caught'; f.num = nextNum(f.gallery);
    if (f.dbId) {
      /* Published pending row: move it to the species table (insert,
         then delete the pending row — one op, retry-safe). */
      const snap = Object.assign({}, f);
      const photoDataUrl = isDataUrl(snap.photo) ? snap.photo : null;
      if (photoDataUrl) snap.photo = null;
      queueOp({ kind: 'confirmPending', localId: f.id, dbId: f.dbId, fish: snap, photoDataUrl, insertedDbId: null });
    } else {
      /* Not published yet: drop its queued pending insert, insert as a
         confirmed catch instead. */
      state.outbox = state.outbox.filter((o) => !(o.kind === 'insertPending' && o.localId === f.id));
      queueInsert(f, {});
    }
    saveState(); render();
    adminMsg(esc(t('saved_caught')) + f.num, true);
  }));
  document.querySelectorAll('[data-delete-pending]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-delete-pending');
    const li = state.pending.findIndex((x) => x.id === id);
    if (li >= 0) { state.pending.splice(li, 1); saveState(); render(); return; }
    const f = state.fish.find((x) => x.id === id && x.status === 'pending');
    if (!f) return;
    state.fish = state.fish.filter((x) => x.id !== f.id);
    if (f.dbId) queueOp({ kind: 'trashDelete', table: 'pending_species', dbId: f.dbId, label: '? · ' + primaryName(f), payload: pendingPayload(f), trashId: null });
    else state.outbox = state.outbox.filter((o) => !(o.kind === 'insertPending' && o.localId === f.id));
    saveState(); render();
  }));
  document.querySelectorAll('[data-approve-gb]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-approve-gb');
    const g = (state.guestbookPending || []).find((x) => String(x.id) === String(id));
    state.guestbookPending = (state.guestbookPending || []).filter((x) => String(x.id) !== String(id));
    if (g) state.guestbook = [g].concat(state.guestbook || []);
    queueOp({ kind: 'guestbookApprove', dbId: id });
    saveState(); render();
  }));
  document.querySelectorAll('[data-delete-gb]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-delete-gb');
    const g = (state.guestbookPending || []).find((x) => String(x.id) === String(id));
    state.guestbookPending = (state.guestbookPending || []).filter((x) => String(x.id) !== String(id));
    queueOp({ kind: 'trashDelete', table: 'guestbook', dbId: id, label: 'Guestbook · ' + ((g && (g.name || g.message)) || ''), payload: { name: (g && g.name) || null, message: (g && g.message) || '', contact: (g && g.contact) || null, approved: false }, trashId: null });
    saveState(); render();
  }));
  document.querySelectorAll('[data-delete-gb-pub]').forEach((b) => b.addEventListener('click', () => {
    const id = b.getAttribute('data-delete-gb-pub');
    const g = (state.guestbook || []).find((x) => String(x.id) === String(id));
    state.guestbook = (state.guestbook || []).filter((x) => String(x.id) !== String(id));
    queueOp({ kind: 'trashDelete', table: 'guestbook', dbId: id, label: 'Guestbook · ' + ((g && (g.name || g.message)) || ''), payload: { name: (g && g.name) || null, message: (g && g.message) || '', contact: (g && g.contact) || null, approved: true }, trashId: null });
    saveState(); render();
  }));
  document.querySelectorAll('[data-restore-trash]').forEach((b) => b.addEventListener('click', async () => {
    const x = (state.trash || []).find((y) => String(y.id) === b.getAttribute('data-restore-trash'));
    if (!x) return;
    state.trash = state.trash.filter((y) => y !== x);
    queueOp({ kind: 'restoreTrash', trashId: x.id, table: x.kind, payload: x.payload, restored: false });
    saveState(); render();
    await processOutbox(false);
    try { await refreshDataset(); } catch (e) {}
    saveState(); render();
  }));
  document.querySelectorAll('[data-purge-trash]').forEach((b) => b.addEventListener('click', () => {
    const x = (state.trash || []).find((y) => String(y.id) === b.getAttribute('data-purge-trash'));
    if (!x || !confirm(t('trash_erase') + ' — ' + (x.label || '') + ' ?')) return;
    state.trash = state.trash.filter((y) => y !== x);
    queueOp({ kind: 'purgeTrash', trashId: x.id, photoFile: storageFileNameFromUrl(x.payload && (x.payload.image_url || x.payload.photo)) });
    saveState(); render();
  }));
  document.querySelectorAll('[data-remove-op]').forEach((b) => b.addEventListener('click', () => {
    const i = parseInt(b.getAttribute('data-remove-op'), 10);
    if (isNaN(i) || !state.outbox[i]) return;
    /* Escape hatch for a stuck op: dropping it abandons the server change
       it represents — the local fish stays as shown. Only for an op that
       can never succeed (e.g. a duplicate). */
    state.outbox.splice(i, 1);
    if (!state.outbox.length) state.syncError = null;
    saveState(); render();
    adminMsg(esc(t('op_removed')), true);
  }));
  const editSel = $('#editSelect');
  if (pendingEditId) { const pid = pendingEditId; pendingEditId = null; setTimeout(() => { editSel.value = pid; editSel.dispatchEvent(new Event('change', { bubbles: true })); const el = $('#adm-fish'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 0); }
  editSel.addEventListener('change', () => {
    const f = state.fish.find((x) => x.id === editSel.value);
    if (!f) { editId = null; $('#numRow').hidden = true; $('#cancelEdit').hidden = true; $('#deleteZone').hidden = true; return; }
    editId = f.id; transferFromId = null; fillForm(f);
    $('#af_gallery').value = f.gallery; $('#af_gallery').disabled = true;
    $('#af_status').value = f.status === 'pending' ? 'pending' : 'caught';
    $('#af_num').value = f.num || '';
    /* A pending catch has no number: no number row, and no number-code
       delete zone (its deletion lives in the pending list). */
    $('#numRow').hidden = f.status === 'pending'; $('#cancelEdit').hidden = false;
    $('#formTitle').textContent = t('edit_title') + ' — ' + (f.status === 'pending' ? '' : '#' + f.num + ' ') + primaryName(f);
    /* Reveal the delete danger zone for this fish, with its confirmation
       block reset (hidden, code cleared, final button disarmed). */
    $('#deleteZone').hidden = f.status === 'pending';
    $('#deleteConfirm').hidden = true;
    $('#deleteCode').value = ''; $('#deleteFinalBtn').disabled = true;
    $('#deleteFishName').innerHTML = '<b>#' + f.num + '</b> — ' + esc(f.name_fr || '') + ' / ' + esc(f.name_en || '') + ' <i>(' + esc(f.scientific) + ')</i>';
  });
  $('#cancelEdit').addEventListener('click', () => { editId = null; render(); });
  /* Protected delete: step 1 reveals the confirmation block; step 2 is
     the final button, which stays disabled until the typed number
     exactly matches the fish being edited (deleteCodeMatches). */
  const deleteCodeInput = $('#deleteCode'), deleteFinalBtn = $('#deleteFinalBtn'), deleteConfirmBox = $('#deleteConfirm');
  $('#deleteFishBtn').addEventListener('click', () => {
    deleteConfirmBox.hidden = false; deleteCodeInput.value = ''; deleteFinalBtn.disabled = true;
    deleteCodeInput.focus();
  });
  $('#deleteCancelBtn').addEventListener('click', () => {
    deleteConfirmBox.hidden = true; deleteCodeInput.value = ''; deleteFinalBtn.disabled = true;
  });
  deleteCodeInput.addEventListener('input', () => {
    const f = state.fish.find((x) => x.id === editId);
    deleteFinalBtn.disabled = !(f && deleteCodeMatches(f, deleteCodeInput.value));
  });
  deleteFinalBtn.addEventListener('click', () => {
    const f = state.fish.find((x) => x.id === editId);
    if (!f || !deleteCodeMatches(f, deleteCodeInput.value)) return; // safety re-checked at click time
    deleteCaughtFish(f);
    editId = null; render(); adminMsg(esc(t('deleted_msg')), true);
  });
  wireCrop();
  /* Endemic auto-check: typing a known endemic's scientific name ticks
     the box. It never unticks: a manual tick (e.g. the undescribed
     checkered sculpin) survives any later typing. */
  const sciInput = $('#af_sci');
  if (sciInput) sciInput.addEventListener('input', () => { const ae = $('#af_endemic'); if (ae && isKnownEndemic(sciInput.value)) ae.checked = true; });
  $('#fishForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const sci = $('#af_sci').value.trim();
    if (!$('#af_en').value.trim() || !sci) return adminMsg(esc(t('required')));
    /* Duplicate warning — across EVERY gallery, Missing Qc/Rt included:
       the same scientific name may legitimately exist twice (e.g. a
       variant), so this only warns and asks. The fish being edited and
       the Missing fiche being transferred never count against
       themselves. */
    const dup = state.fish.concat(state.pending).find((x) => norm(x.scientific) === norm(sci) && x.id !== editId && x.id !== transferFromId);
    if (dup) {
      const dupCode = dup.status === 'missing' ? codeBadge(dup) + ' ' : (dup.status === 'pending' ? '? ' : (dup.num ? '#' + dup.num + ' ' : ''));
      if (!confirm(t('dup_title') + ' — ' + t('dup_msg') + dupCode + primaryName(dup) + ' (' + dup.scientific + '). ' + t('dup_ask'))) return;
    }
    const waterVal = $('#af_water').value;
    const base = {
      name_en: $('#af_en').value.trim(), name_fr: $('#af_fr').value.trim(), local: ($('#af_local') ? $('#af_local').value.trim() : ''), scientific: sci,
      family: $('#af_family').value.trim(), category: waterVal, water: waterVal === 'Variant' ? 'Freshwater' : waterVal,
      date: $('#af_date').value,
      country: $('#af_country').value.trim(), place: $('#af_place').value.trim(),
      inaturalist: $('#af_inat').value.trim(), notes: $('#af_notes').value.trim(), photo: formPhoto,
      endemic: !!($('#af_endemic') && $('#af_endemic').checked), designation: $('#af_designation') ? $('#af_designation').value : 'variant'
    };
    /* Family is mandatory: the species table refuses a fish without one
       (NOT NULL), and a missing family used to fail only later, as a
       cryptic sync 400 on confirm. Fail here, in the form, instead. */
    if (!base.family) { adminMsg(esc(t('family_required')), false); return; }
    const editTarget = editId ? state.fish.find((x) => x.id === editId) : null;
    const targetGallery = editTarget ? editTarget.gallery : $('#af_gallery').value;
    if (targetGallery === 'subspecies') {
      // A subspecies keeps the 'Variant' display label; the chosen value is its REAL water type.
      base.category = base.designation === 'subspecies' ? 'Subspecies' : 'Variant';
      base.water = (waterVal === 'Variant' || waterVal === 'Subspecies') ? ((editTarget && editTarget.water) || 'Freshwater') : waterVal;
    }
    if (editId) {
      const f = state.fish.find((x) => x.id === editId); if (!f) return;
      if (waterVal === 'Variant' && f.water) base.water = f.water; // keep the real water type behind the Variant label
      const oldNum = f.num;
      const peersBefore = state.fish.filter((x) => x.gallery === f.gallery && x.status === 'caught')
        .map((x) => ({ id: x.id, dbId: x.dbId, num: x.num }));
      Object.assign(f, base);
      if (f.status === 'pending') {
        /* Editing a pending catch: no number, no shift — just patch the
           pending row (or fold the edit into its queued insert). */
        const photoDataUrl = isDataUrl(formPhoto) ? formPhoto : null;
        const snap = Object.assign({}, f); if (photoDataUrl) snap.photo = null;
        if (f.dbId) {
          state.outbox.push({ kind: 'updatePending', dbId: f.dbId, fish: snap, photoDataUrl: photoDataUrl || null });
        } else {
          const q = state.outbox.find((o) => o.kind === 'insertPending' && o.localId === f.id);
          if (q) { Object.assign(q.fish, snap); if (photoDataUrl) { q.photoDataUrl = photoDataUrl; q.fish.photo = null; } }
        }
        saveState(); processOutbox(false);
        editId = null; render(); adminMsg(esc(t('updated')), true); return;
      }
      const wanted = parseInt($('#af_num').value, 10);
      if (wanted && wanted !== f.num) {
        const peers = state.fish.filter((x) => x.gallery === f.gallery && x.status === 'caught').sort((a, b) => a.num - b.num);
        peers.splice(peers.indexOf(f), 1);
        const at = Math.max(0, Math.min(peers.length, wanted - 1));
        peers.splice(at, 0, f);
        peers.forEach((x, i) => { x.num = i + 1; });
      }
      /* S12 shift, mirrored to Supabase: peers whose number changed get a
         capture_number PATCH, ordered to avoid transient duplicates
         (descending when numbers go up, ascending when they go down). */
      const newNumById = {}; state.fish.forEach((x) => { newNumById[x.id] = x.num; });
      const shiftOps = peersBefore
        .filter((p) => p.dbId && p.id !== f.id && newNumById[p.id] !== p.num)
        .map((p) => ({ kind: 'patchNum', dbId: p.dbId, num: newNumById[p.id] }));
      if (wanted && wanted < oldNum) shiftOps.sort((a, b) => b.num - a.num);
      else if (wanted && wanted > oldNum) shiftOps.sort((a, b) => a.num - b.num);
      const photoDataUrl = isDataUrl(formPhoto) ? formPhoto : null;
      const snap = Object.assign({}, f); if (photoDataUrl) snap.photo = null;
      queueUpdate(f, snap, photoDataUrl, shiftOps);
      saveState(); editId = null; render(); adminMsg(esc(t('updated')), true); return;
    }
    const gallery = $('#af_gallery').value;
    const asPending = $('#af_status').value === 'pending';
    const nf = Object.assign({ id: 'local-' + Date.now(), dbId: null, num: null, quest: null, gallery, status: asPending ? 'pending' : 'caught', suggested_place: '', when: '' }, base);
    const wasTransfer = !!transferFromId;
    let transferDbId = null, transferTable = 'missing_species';
    if (wasTransfer) {
      const tf = state.fish.find((x) => x.id === transferFromId);
      if (tf) { transferDbId = tf.dbId || null; transferTable = tableForGallery(tf.gallery); }
      state.fish = state.fish.filter((x) => x.id !== transferFromId);
    }
    if (asPending) {
      /* Published as "Unconfirmed": it joins the gallery at once (badged),
         and the pending insert queues for sync like any other write. */
      state.fish.push(nf); queueInsertPending(nf, { transferDbId, transferTable });
    }
    else { nf.num = nextNum(gallery); state.fish.push(nf); queueInsert(nf, { transferDbId, transferTable }); }
    transferFromId = null; saveState(); render();
    adminMsg(esc(wasTransfer ? t('transferred') + ' ' : '') + esc(asPending ? t('saved_pending') : t('saved_caught') + nf.num), true);
  });
  if (transferFromId) {
    const f = state.fish.find((x) => x.id === transferFromId);
    /* A transferred quest has no date yet: start the field on today (the
       publication day) instead of blank — same rule as a fresh add. */
    if (f) { fillForm(f); if (!$('#af_date').value) $('#af_date').value = todayLocalISO(); $('#af_gallery').value = 'main'; $('#af_status').value = 'caught'; $('#formTitle').textContent = t('transfer') + ' — ' + primaryName(f); }
  }
}

/* ---------------- global wiring ---------------- */
document.addEventListener('click', (e) => { const ts = e.target.closest('[data-trsort]'); if (ts) { trSort = ts.dataset.trsort; render(); return; }
  const nav = e.target.closest('a[data-nav]');
  if (nav) { e.preventDefault(); const n = nav.getAttribute('data-nav'); go(n === 'home' ? { name: 'home' } : n === 'admin' ? { name: 'admin' } : { name: 'gallery', gallery: n }); return; }
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); const n = g.getAttribute('data-go'); go(n === 'admin' ? { name: 'admin' } : n === 'stats' ? { name: 'stats' } : n === 'trophies' ? { name: 'trophies' } : n === 'guestbook' ? { name: 'guestbook' } : n === 'home' ? { name: 'home' } : { name: 'gallery', gallery: n }); return; }
  const regions = e.target.closest('[data-regions]');
  if (regions) { e.preventDefault(); openRegions(); return; }
  const qr = e.target.closest('[data-qr]');
  if (qr) { e.preventDefault(); openQr(); }
});
const THEME_KEY = 'ozbakTheme';
function syncThemeBtn() { const b = $('#themeToggle'); if (b) b.textContent = document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙'; }
syncThemeBtn();
$('#themeToggle').addEventListener('click', () => { const dark = document.documentElement.dataset.theme !== 'dark'; if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme; try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch (e) {} syncThemeBtn(); });
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-stat-kind]'); if (!el) return;
  const kind = el.getAttribute('data-stat-kind'), val = el.getAttribute('data-stat-value') || '';
  galFilters = { q: '', family: '', type: '', code: '', country: '', place: '', year: '', region: '', zone: '', endemic: false, unique: false, sort: 'number', dir: 'desc' };
  if (kind === 'place') { const parts = val.split('|'); galFilters.country = parts[0] || ''; galFilters.place = parts[1] || ''; }
  else galFilters[kind] = val;
  window._lastGal = 'main';
  go({ name: 'gallery', gallery: 'main' });
});
$('#langToggle').addEventListener('click', () => { lang = lang === 'en' ? 'fr' : 'en'; localStorage.setItem(LANG_KEY, lang); render(); });
$('#burger').addEventListener('click', () => $('#mainnav').classList.toggle('open'));
document.querySelectorAll('.mainnav .drop').forEach(wireDrop);
document.addEventListener('click', (e) => { if (!e.target.closest('.drop')) closeDrops(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrops(); });
$('#popupClose').addEventListener('click', closePopup);
$('#popup').addEventListener('click', (e) => { const r = e.target.closest('[data-region]'); if (r) { openRegionGallery(r.getAttribute('data-region')); return; } if (e.target.id === 'popup' || e.target.closest('.regions-fullwrap')) closePopup(); });

/* Swipe left/right in a fish popup: previous/next fiche of the gallery. */
let _swipeX = null, _swipeY = null;
$('#popupContent').addEventListener('touchstart', (e) => { const t0 = e.changedTouches[0]; _swipeX = t0.clientX; _swipeY = t0.clientY; }, { passive: true });
$('#popupContent').addEventListener('touchend', (e) => {
  if (_swipeX === null || !popupCurrentId) return;
  const t0 = e.changedTouches[0], dx = t0.clientX - _swipeX, dy = t0.clientY - _swipeY;
  _swipeX = null;
  if (Math.abs(dx) < 60 || Math.abs(dy) > 60) return;
  const i = popupNavIds.indexOf(popupCurrentId); if (i < 0) return;
  const j = dx < 0 ? i + 1 : i - 1;
  if (j >= 0 && j < popupNavIds.length) openPopup(popupNavIds[j]);
}, { passive: true });
document.addEventListener('keydown', (e) => {
  if ($('#popup').hidden || !popupCurrentId) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  const i = popupNavIds.indexOf(popupCurrentId); if (i < 0) return;
  if (e.key === 'ArrowLeft' && i > 0) openPopup(popupNavIds[i - 1]);
  if (e.key === 'ArrowRight' && i < popupNavIds.length - 1) openPopup(popupNavIds[i + 1]);
});
/* Back-to-top floating button, appears after scrolling down. */
const _topBtn = document.createElement('button');
_topBtn.id = 'topBtn'; _topBtn.textContent = '↑'; _topBtn.hidden = true;
_topBtn.setAttribute('aria-label', 'Back to top');
document.body.appendChild(_topBtn);
window.addEventListener('scroll', () => { _topBtn.hidden = window.scrollY < 600; }, { passive: true });
_topBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

if ('serviceWorker' in navigator) { window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {})); }

/* Ask the browser to keep this app's storage (offline dataset + photo
   cache) persistent, so Android does not evict it under storage pressure. */
if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(() => {}); }

initApp();
