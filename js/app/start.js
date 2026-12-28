auth.onAuthStateChanged(user => {
  if (user) {
    state.user = user;
    showAppShell();
    listenProfile(user.uid);
    listenPosts();
    listenProfiles();
    listenStories();
    listenNpcProfiles();
    listenHighlights();
    listenSiteSettings();
    listenNotifications(user.uid);
    listenDMs(user.uid);
    listenFollowing(user.uid);
    listenSaves(user.uid);
    retryManagedImageRemovals(user.uid);
    initializeNavigation();
  } else {
    postDrafts.release();
    postDrafts.resetEditor();
    document.getElementById('admin-root')?.replaceChildren();
    stopWatchingOpenPost();
    state.user = null;
    state.profile = null;
    state.posts = [];
    state.stories = [];
    state.notifications = [];
    state.dmThreads = [];
    state.saves = {};
    showAuth();
  }
});
