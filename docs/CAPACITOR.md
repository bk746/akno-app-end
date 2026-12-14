# Akno sur l'App Store (Capacitor)

L'app iPhone est une coque native qui ouvre le site en ligne **https://akno-app-end.vercel.app**.
Face ID, haptique, clavier, barre d'état et écran de lancement sont natifs.

## Ce qui demande une nouvelle version sur le Mac, et ce qui n'en demande pas

- **Changement de pages, de styles ou de code de l'app (JS / CSS)** : un simple push sur GitHub suffit.
  Vercel met le site à jour et l'app iPhone le charge à la prochaine ouverture. Pas besoin du Mac.
- **Changement natif** (fichier `capacitor.config.json`, nouveau plugin Capacitor, icône, écran de lancement,
  textes de permissions, dossier `ios/` ou `android/`) : il faut refaire une version sur le Mac (étapes 5 à 9).
- Sans internet, l'app affiche une page « Pas de connexion » avec un bouton Réessayer.

---

## Première fois : à faire une seule fois

### Étape 1 · Installer les outils sur le Mac
1. Installe **Xcode** depuis l'App Store du Mac (version 26 ou plus récente), ouvre-le une fois et accepte les composants.
2. Installe **Node.js 24** ou plus récent depuis https://nodejs.org (bouton « LTS »).
3. Installe **Git** si le Mac le demande (il propose de l'installer tout seul la première fois).

Pas besoin de CocoaPods : cette version de Capacitor utilise Swift Package Manager, intégré à Xcode.

### Étape 2 · Récupérer le projet
Ouvre l'app **Terminal** et tape, une ligne après l'autre :

```
git clone https://github.com/bk746/akno-app-end.git
cd akno-app-end
npm install
```

### Étape 3 · Créer l'app dans App Store Connect
1. Va sur https://appstoreconnect.apple.com > **Apps** > **+** > **Nouvelle app**.
2. Plateforme : iOS. Nom : Akno. Langue : Français.
3. Identifiant de bundle : choisis **com.akno.app** (s'il n'apparaît pas, crée-le d'abord sur
   https://developer.apple.com/account/resources/identifiers avec ce même identifiant).
4. SKU : `akno`. Valide.

### Étape 4 · Autoriser le retour de connexion Apple / Google
Dans Supabase > **Authentication** > **URL Configuration** > **Redirect URLs**, ajoute :

```
com.akno.app://auth/callback
```

(La connexion par e-mail fonctionne sans ça ; c'est seulement pour les boutons Apple et Google.)

---

## À chaque nouvelle version native

### Étape 5 · Mettre le projet à jour
Dans le Terminal, dans le dossier `akno-app-end` :

```
git pull
npm install
npm run build
npx cap sync ios
```

### Étape 6 · Ouvrir le projet dans Xcode
```
npx cap open ios
```

Xcode s'ouvre. Attends que la barre du haut ait fini de charger les paquets (« Resolving packages »).

### Étape 7 · Signer avec ton compte Apple (la première fois seulement)
1. Dans la colonne de gauche, clique sur **App** (l'icône bleue tout en haut).
2. Onglet **Signing & Capabilities**.
3. Coche **Automatically manage signing**.
4. **Team** : choisis ton nom (ton compte Apple Developer). Si ton compte n'apparaît pas :
   Xcode > Réglages > Comptes > **+** > Apple ID.
5. Vérifie que **Bundle Identifier** vaut `com.akno.app`.

### Étape 8 · Tester sur ton iPhone (facultatif mais conseillé)
1. Branche ton iPhone au Mac avec un câble et déverrouille-le.
2. En haut de Xcode, choisis ton iPhone dans la liste des appareils.
3. Clique sur le bouton **▶** (Lecture). La première fois, sur l'iPhone : Réglages > Confidentialité et sécurité >
   **Mode développeur** à activer, puis Réglages > Général > VPN et gestion de l'appareil > fais confiance à ton compte.

### Étape 9 · Envoyer sur TestFlight
1. Avant chaque envoi, augmente le numéro de build : onglet **General** > **Build** (1, puis 2, puis 3…).
2. En haut de Xcode, choisis l'appareil **Any iOS Device (arm64)**.
3. Menu **Product** > **Archive**. Attends la fin (quelques minutes).
4. La fenêtre **Organizer** s'ouvre : clique **Distribute App** > **App Store Connect** > **Upload**, puis Suivant jusqu'au bout.
5. Après 10 à 30 minutes, la version apparaît dans App Store Connect > ton app > **TestFlight**.
6. Ajoute-toi comme testeur interne, installe l'app **TestFlight** sur l'iPhone et installe Akno.

---

## Android (plus tard)
Le dossier `android/` est prêt. Il faudra Android Studio : `npm run build`, `npx cap sync android`,
`npx cap open android`, puis **Build > Generate Signed App Bundle** pour obtenir le fichier .aab à envoyer sur Google Play.

## À savoir avant la publication publique (pas pour TestFlight interne)
- **Icône** : l'icône actuelle est provisoire (le mot « akno » blanc sur fond noir, repris de l'écran de lancement).
  Remplace `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png` par l'icône finale (1024 × 1024, sans transparence).
- **Abonnement** : Apple refuse en général une app iPhone qui vend un abonnement par Stripe.
  Avant la soumission à la vérification d'Apple, il faudra masquer l'achat d'abonnement dans l'app native.
- **Notifications** (AD-104) : les notifications web (PWA) ne fonctionnent pas dans l'app native ; l'app utilise les
  notifications Apple (APNs). Dans Xcode : Signing & Capabilities > + Capability > **Push Notifications**. Sur Vercel :
  `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY` (contenu du fichier .p8), `APNS_BUNDLE_ID` (com.akno.app) et `APNS_ENV`
  (`sandbox` pour une app lancée depuis Xcode, `production` pour TestFlight / App Store). Migration Supabase :
  `supabase/migrations/20261214_01_device_tokens.sql`.
