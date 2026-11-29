# Anecdotes-E

A static website (HTML, CSS, JavaScript) hosted on GitHub Pages. Posts, view counts and the admin login are handled by Firebase (free plan).

## Files to upload to GitHub

| File | What it is |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The website |
| `firebase-config.js` | Your Firebase settings (you edit this one) |
| `favicon.ico`, `icon-512.png`, `apple-touch-icon.png` | The site icon shown in the browser tab and on phone home screens |

Upload them all to the **root** of the repository, next to each other.

## 1. Create the Firebase project (free)

1. Go to https://console.firebase.google.com and click **Add project**.
2. **Build > Authentication > Get started > Sign-in method > Email/Password > Enable**.
3. **Authentication > Users > Add user**. Email: `admin@anecdotes-e.com` (it must match `ADMIN_EMAIL` in `firebase-config.js`). Password: choose a new, strong password. This is the admin password.
4. **Build > Firestore Database > Create database**. Choose **Production mode** and the region closest to you.
5. **Project settings (gear icon) > General > Your apps > Web (`</>`)**. Register the app, then copy the `firebaseConfig` values into `firebase-config.js`.

## 2. Firestore rules

Open **Firestore Database > Rules**, paste the following and click **Publish**. If you used a different admin email, change it in the first line of `isAdmin()`.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isAdmin() {
      return request.auth != null && request.auth.token.email == 'admin@anecdotes-e.com';
    }
    match /posts/{id} {
      allow read: if true;
      allow create, delete: if isAdmin();
      allow update: if isAdmin() || (
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(['views'])
        && request.resource.data.views == resource.data.views + 1);
    }
    match /stats/{id} {
      allow read: if true;
      allow create: if isAdmin() || (
        request.resource.data.keys().hasOnly(['visits'])
        && request.resource.data.visits == 1);
      allow update: if isAdmin() || (
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(['visits'])
        && request.resource.data.visits == resource.data.visits + 1);
    }
    match /todos/{id}    { allow read: if true; allow write: if isAdmin(); }
    match /settings/{id} { allow read: if true; allow write: if isAdmin(); }
  }
}
```

These rules let everyone read the site, let visitors add exactly +1 to a view or visit counter, and let only the admin account create, edit or delete anything else.

## 3. Publish on GitHub Pages

1. Create a repository and upload the files above.
2. **Settings > Pages > Build and deployment > Deploy from a branch > `main` / `(root)` > Save**.
3. Wait a minute, then open `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/`.
4. In Firebase, go to **Authentication > Settings > Authorized domains > Add domain** and add `YOUR-USERNAME.github.io`. Without this step, the admin login will not work on the live site.

## How to use it

- **Log in as admin:** click the small **Admin** link in the footer (or open `...#admin`) and enter the password. The password is asked again every time the page is opened.
- **New post:** click **+ New Post**, add a title, an optional tag, the content and up to 10 images. The newest post always appears first.
- **Share a post:** click **Share**. The link is copied automatically. Anyone who opens it lands directly on that post.
- **Featured images:** click **Featured Images** to set the 3 images that slide across the Home page every 5 seconds.
- **About page:** click **Edit About**.
- **To Do List:** on the **New** page. Only the admin can add, tick or remove tasks. Everyone else can read it.
- **Views and visits:** every post shows its view count, and the footer shows total site visits. Each browser is counted once, and the admin is not counted.

## Good to know

- Images are stored inside the database, so they are compressed automatically (about 85 KB each, 10 per post). This keeps everything on Firebase's free plan with no Storage bucket.
- Change the admin password any time in **Firebase > Authentication > Users**. It is never written in the website's code.
