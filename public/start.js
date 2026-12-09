// Starts the app once every page file has loaded.
(async () => {
  try { OD.ME = await OD.GET('/api/me'); } catch (e) { OD.ME = null; }
  if (OD.ME && !location.hash) location.hash = OD.isAdmin() ? '#/orders' : '#/shop';
  OD.render();
})();
