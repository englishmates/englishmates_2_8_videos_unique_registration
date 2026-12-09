(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', function () {
    const $ = id => document.getElementById(id);
    const config = {
      apiKey: 'AIzaSyCFuF2PBq09cKOHBuoLDoypEgrI1gSmm4c',
      authDomain: 'englishmates-ratangarh-933f1.firebaseapp.com',
      projectId: 'englishmates-ratangarh-933f1',
      storageBucket: 'englishmates-ratangarh-933f1.firebasestorage.app',
      messagingSenderId: '501474121790',
      appId: '1:501474121790:web:5097a43a6be4e7bc07996f6'
    };
    const ADMIN_EMAIL = 'bddayma12@gmail.com';
    const app = firebase.apps.find(item => item.name === '[DEFAULT]') || firebase.initializeApp(config);
    const auth = app.auth();
    const query = new URLSearchParams(window.location.search);
    const nextPath = safeNext(query.get('next'));
    let createMode = true;
    let activeUser = null;
    let authReady = auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);

    function safeNext(value) {
      const candidate = String(value || '/').trim();
      if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\')) return '/';
      try {
        const url = new URL(candidate, window.location.origin);
        if (url.origin !== window.location.origin) return '/';
        return url.pathname + url.search + url.hash;
      } catch (_) { return '/'; }
    }
    function message(text, error) {
      const node = $('authMessage');
      node.textContent = text || '';
      node.classList.toggle('error', !!error);
    }
    function verificationMessage(text, error) {
      const node = $('verifyMessage');
      node.textContent = text || '';
      node.classList.toggle('error', !!error);
    }
    function setMode(create) {
      createMode = create;
      $('createTab').setAttribute('aria-pressed', String(create));
      $('signInTab').setAttribute('aria-pressed', String(!create));
      $('welcomeTitle').textContent = create ? 'Create your account' : 'Welcome back';
      $('emailSubmit').textContent = create ? 'Create account' : 'Sign in';
      $('password').autocomplete = create ? 'new-password' : 'current-password';
      $('password').minLength = create ? 8 : 1;
      $('resetButton').hidden = create;
      message('', false);
    }
    function showVerification(user) {
      $('authView').classList.add('verify');
      $('verifyView').classList.add('show');
      $('verifyText').textContent = 'We sent a verification link to ' + (user.email || 'your email') + '. Open it, then return to the Englishmates app.';
      verificationMessage('', false);
    }
    function friendly(error) {
      const known = {
        'auth/email-already-in-use': 'This email already has an account. Choose Sign in.',
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/weak-password': 'Choose a password with at least 8 characters.',
        'auth/invalid-credential': 'The email or password is incorrect.',
        'auth/user-not-found': 'No account was found for this email. Create an account first.',
        'auth/wrong-password': 'The email or password is incorrect.',
        'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
        'auth/unauthorized-domain': 'This app domain is not authorised in Firebase Authentication.',
        'auth/network-request-failed': 'Connection failed. Check your internet and try again.'
      };
      return known[error && error.code] || error && error.message || 'Could not sign in. Please try again.';
    }
    async function sendVerification(user) {
      const continueUrl = Englishmates.page('app-login.html?next=' + encodeURIComponent(nextPath));
      await user.sendEmailVerification({ url: continueUrl, handleCodeInApp: false });
    }
    async function doSignIn() {
      const email = $('email').value.trim();
      const password = $('password').value;
      if (!email || !password) throw new Error('Enter your email address and password.');
      if (createMode && password.length < 8) throw new Error('Choose a password with at least 8 characters.');
      if (email.toLowerCase() === ADMIN_EMAIL) throw new Error('Use the separate Admin sign-in page for the administrator account.');
      await authReady;
      if (createMode) {
        const credential = await auth.createUserWithEmailAndPassword(email, password);
        await sendVerification(credential.user);
        showVerification(credential.user);
        verificationMessage('Account created. Verify your email to unlock account features.', false);
      } else {
        const credential = await auth.signInWithEmailAndPassword(email, password);
        await credential.user.reload();
        if (!credential.user.emailVerified) showVerification(credential.user);
      }
    }
    $('createTab').addEventListener('click', () => setMode(true));
    $('signInTab').addEventListener('click', () => setMode(false));
    $('authForm').addEventListener('submit', async event => {
      event.preventDefault();
      const button = $('emailSubmit');
      button.disabled = true;
      button.textContent = createMode ? 'Creating account…' : 'Signing in…';
      message('', false);
      try { await doSignIn(); }
      catch (error) { message(friendly(error), true); }
      finally { button.disabled = false; button.textContent = createMode ? 'Create account' : 'Sign in'; }
    });
    $('googleButton').addEventListener('click', async () => {
      const button = $('googleButton');
      button.disabled = true;
      message('Connecting securely with Google…', false);
      try {
        await authReady;
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const credential = await auth.signInWithPopup(provider);
        if ((credential.user.email || '').toLowerCase() === ADMIN_EMAIL) {
          await auth.signOut();
          throw new Error('Use the separate Admin sign-in page for the administrator account.');
        }
      } catch (error) { message(friendly(error), true); }
      finally { button.disabled = false; }
    });
    $('resetButton').addEventListener('click', async () => {
      try {
        const email = $('email').value.trim();
        if (!email) throw new Error('Enter your email address first.');
        await auth.sendPasswordResetEmail(email);
        message('Password reset email sent. Check your inbox and spam folder.', false);
      } catch (error) { message(friendly(error), true); }
    });
    $('verifiedButton').addEventListener('click', async () => {
      try {
        if (!auth.currentUser) throw new Error('Sign in again to continue.');
        await auth.currentUser.reload();
        if (auth.currentUser.emailVerified) { $('loadingView').classList.add('show'); $('verifyView').classList.remove('show'); window.location.replace(nextPath); }
        else verificationMessage('Your email is not verified yet. Open the verification link, then try again.', true);
      } catch (error) { verificationMessage(friendly(error), true); }
    });
    $('resendButton').addEventListener('click', async () => {
      try {
        if (!auth.currentUser) throw new Error('Sign in again to resend the verification link.');
        await sendVerification(auth.currentUser);
        verificationMessage('A new verification link has been sent. Check your inbox and spam folder.', false);
      } catch (error) { verificationMessage(friendly(error), true); }
    });
    $('switchAccountButton').addEventListener('click', async () => {
      await auth.signOut();
      $('verifyView').classList.remove('show');
      $('authView').classList.remove('verify');
      setMode(true);
      $('email').focus();
    });
    auth.onAuthStateChanged(async user => {
      activeUser = user;
      if (!user) return;
      try { await user.reload(); } catch (_) {}
      if ((user.email || '').toLowerCase() === ADMIN_EMAIL) {
        await auth.signOut();
        message('Use the separate Admin sign-in page for the administrator account.', true);
        return;
      }
      if (user.emailVerified) {
        $('authView').classList.add('verify');
        $('verifyView').classList.remove('show');
        $('loadingView').classList.add('show');
        window.location.replace(nextPath);
      } else if (user.providerData.some(provider => provider.providerId === 'google.com')) {
        try { await user.reload(); } catch (_) {}
        if (auth.currentUser && auth.currentUser.emailVerified) window.location.replace(nextPath);
        else showVerification(user);
      } else {
        showVerification(user);
      }
    });
    authReady.then(() => {
      if (!activeUser) { $('authMessage').textContent = 'Choose how you’d like to continue.'; setMode(true); }
    }).catch(error => message(friendly(error), true));
  });
}());
