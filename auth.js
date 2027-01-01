// Teacher sign-in helpers, shared by login.html, create.html and golive.html.
// Load after config.js and supabase.js.
window.SparkAuth = (function () {
  const client = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);

  async function session() {
    const { data } = await client.auth.getSession();
    return data.session; // null when signed out
  }

  // The signed-in person's Spark profile. Spark shares its Supabase project
  // with another app, so someone may have an account but no Spark profile
  // yet: create one on first visit (the database forces approved = false).
  async function profile() {
    const s = await session();
    if (!s) return null;
    const { data, error } = await client
      .from("spark_profiles")
      .select("display_name, approved")
      .eq("id", s.user.id)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;

    const meta = s.user.user_metadata || {};
    const fallback = (s.user.email || "").split("@")[0];
    const display_name = String(meta.display_name || fallback).slice(0, 80);
    const { error: insertError } = await client
      .from("spark_profiles")
      .insert({ id: s.user.id, display_name });
    // 23505 = already exists (e.g. created in another tab at the same moment)
    if (insertError && insertError.code !== "23505") throw insertError;
    return { display_name, approved: false };
  }

  // Gate for teacher-only pages. Sends signed-out visitors to the login page
  // and shows a notice instead of the page to teachers awaiting approval.
  // Resolves with { session, profile } for approved teachers.
  async function requireTeacher() {
    const s = await session();
    if (!s) {
      // Just the page name, so it works under a sub-path (GitHub Pages).
      const back = encodeURIComponent((location.pathname.split("/").pop() || "index.html") + location.search);
      location.replace("login.html?next=" + back);
      return new Promise(() => {}); // page is navigating away
    }
    const p = await profile();
    if (!p || !p.approved) {
      document.body.innerHTML = `
        <header class="site-nav"><div class="nav-inner">
          <a href="index.html" class="logo">Spark</a>
          <div class="nav-actions"><button type="button" id="signOutLink" class="btn btn-ghost btn-sm">Sign out</button></div>
        </div></header>
        <main class="container" style="max-width:520px; padding-top:8vh; padding-bottom:64px;">
          <div class="card card-elevated center">
            <div class="icon-circle"><svg class="i" aria-hidden="true"><use href="icons.svg?v=202701011700#sprout"/></svg></div>
            <h1 class="card-title">You're on the list</h1>
            <p class="muted" style="margin:10px 0 28px;">
              Your teacher account is waiting for approval. Once the Spark team
              approves it, you can create and teach classes from here.
            </p>
            <a href="index.html" class="btn btn-dark">Back to Spark</a>
          </div>
        </main>`;
      document.getElementById("signOutLink").onclick = () => signOut();
      return new Promise(() => {}); // stop the page here
    }
    return { session: s, profile: p };
  }

  // Current access token for backend calls (supabase-js refreshes it as needed).
  async function accessToken() {
    const s = await session();
    return s ? s.access_token : null;
  }

  async function signOut() {
    await client.auth.signOut();
    location.href = "login.html";
  }

  // Change the name students see. Teachers may update only display_name.
  async function setDisplayName(name) {
    const s = await session();
    if (!s) throw new Error("Not signed in");
    const display_name = String(name).trim().slice(0, 80);
    const { error } = await client
      .from("spark_profiles")
      .update({ display_name })
      .eq("id", s.user.id);
    if (error) throw error;
    return display_name;
  }

  return { client, session, profile, requireTeacher, accessToken, signOut, setDisplayName };
})();
