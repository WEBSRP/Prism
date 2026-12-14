import { hostSignalSource } from '../ui/main.js';
const login = hostSignalSource();
export function getLoginManager() {
  return login;
}
