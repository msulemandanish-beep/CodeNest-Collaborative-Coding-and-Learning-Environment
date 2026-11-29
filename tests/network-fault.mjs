// Forward real traffic unchanged; close the transport to exercise reconnects.
export async function networkFault(page) {
  let disconnected = false;
  const sockets = new Set();
  await page.routeWebSocket(/\/api\/(v2\/)?rooms\/[^/]+\/socket/, route => {
    if (disconnected) { void route.close({code:1012,reason:'Test network interruption'}); return; }
    const upstream = route.connectToServer();
    const pair = {route,upstream}; sockets.add(pair);
    route.onClose((code,reason) => { sockets.delete(pair); void upstream.close({code,reason}); });
    upstream.onClose((code,reason) => { sockets.delete(pair); void route.close({code,reason}); });
  });
  return {
    async disconnect() {
      disconnected = true;
      await Promise.all([...sockets].map(async ({route,upstream}) => {
        await route.close({code:1012,reason:'Test network interruption'});
        await upstream.close({code:1012,reason:'Test network interruption'});
      }));
      sockets.clear();
    },
    reconnect() { disconnected = false; }
  };
}
