import {businessTracks} from './specialty-business.mjs';
import {opsTracks} from './specialty-ops.mjs';

export const specialtyWorlds=Object.freeze({
  uxui:businessTracks.uxui,
  devops:opsTracks.devops,
  'product-manager':businessTracks['product-manager'],
  founder:businessTracks.founder,
  security:opsTracks.security,
});
