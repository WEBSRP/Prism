import Gio from 'gi://Gio';
import Polkit from 'gi://Polkit?version=1.0';

const action = 'local.widgetkit.prism.reveal-clipboard';

// The system agent owns the password dialog. Only a decision crosses D-Bus.
// The policy denies access unless its matching root-only rule is installed.
export async function authorize(cancel) {
  const bus = await new Promise((resolve, reject) => {
    Gio.bus_get(Gio.BusType.SYSTEM, cancel, (_source, res) => {
      try { resolve(Gio.bus_get_finish(res)); } catch (error) { reject(error); }
    });
  });
  const authority = await new Promise((resolve, reject) => {
    Polkit.Authority.get_async(cancel, (_source, res) => {
      try { resolve(Polkit.Authority.get_finish(res)); } catch (error) { reject(error); }
    });
  });
  const subject = Polkit.SystemBusName.new(bus.get_unique_name());
  return new Promise((resolve, reject) => {
    authority.check_authorization(subject, action, null,
      Polkit.CheckAuthorizationFlags.ALLOW_USER_INTERACTION, cancel, (agent, res) => {
        try {
          const result = agent.check_authorization_finish(res);
          resolve(result.get_is_authorized() && !result.get_retains_authorization() &&
            !result.get_temporary_authorization_id());
        } catch (error) {
          reject(error);
        }
      });
  });
}
