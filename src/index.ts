import * as xb from 'xrblocks';
import { beaconStore } from './state/beaconStore.ts';
import { BeaconShell } from './ui/BeaconShell.ts';
import { BeaconSpatialScene } from './xr/BeaconSpatialScene.ts';

document.addEventListener('DOMContentLoaded', async () => {
  const options = new xb.Options();
  options.setAppTitle('BEACON');
  options.setAppDescription('Your Business. Intelligently Connected.');

  xb.add(new BeaconSpatialScene());
  await xb.init(options);

  await beaconStore.init();

  const root = document.getElementById('beacon-root');
  if (root) {
    new BeaconShell(root);
  }
});
