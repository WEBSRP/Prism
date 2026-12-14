# Clipboard history

Open **Prism → Gallery → Add Clipboard**. History starts off. Select **Enable history** to listen for subsequent copies. All Clipboard cards share this setting and one history. Use **Settings → Clipboard privacy** to turn history off and clear it.

## Reading and reusing entries

- Use the header arrows to page through copies. The expanded card can show all ten entries at the standard size. Click text for a paged view. The rightmost Copy button always copies the whole entry, including tabs, spaces and trailing newlines. Reusing an entry leaves it in position. The eleventh distinct copy replaces the oldest.
- Prism supports UTF-8 text and code up to 64 KiB, URI lists and PNG or JPEG data up to 1 MiB each. Text takes precedence over rich formats. Image rows show format and size. Copy returns the stored image bytes. Unsupported, invalid, empty or oversized transfers are skipped.
- Select the open padlock to mark an item confidential. **Mask all** protects current and future copies. Switching back to **Auto-mask** affects future copies only. Previously locked entries remain protected.
- Automatic masking recognizes password-manager hints and patterns such as numeric verification codes, credential labels, private key headers and some token formats. It can miss secrets or mask ordinary text. Use **Mask all** before copying sensitive material.

## One-time root authentication setup

Prism ships an inactive policy and rule. To unlock confidential items, review the two files in `packaging/` and run this command from a trusted checkout. The packaged extension also includes these files and the installer.

```sh
sudo ./scripts/clipboard-auth.sh install
```

The installer writes only the dedicated action and rule under `/usr/share/polkit-1`. It leaves accounts and the desktop session untouched. Unlocking requires polkit, its GJS bindings (`gir1.2-polkit-1.0` on Debian), a session authentication agent and a system that permits root authentication. The rule requests root for this action in an active local session. If authentication is unavailable, cancelled or denied, the entry stays masked. Leave the root account locked if system policy requires it.

Use the closed padlock to reveal one entry for up to 15 seconds. Copying, closing the expanded card or suspending the card ends access. Copy on a masked entry requests authentication and copies directly without displaying the text. Enter passwords only in the system prompt. Prism receives a decision and never runs a privileged command to access history.

To remove the matching policy files, run the following from the same source before uninstalling Prism. The regular user uninstaller cannot remove system policy files.

```sh
sudo ./scripts/clipboard-auth.sh remove
```

## Privacy boundaries

Masking controls access **inside Prism**. The active system clipboard remains available for normal paste. Other clipboard managers and applications may keep their own copies. A password manager clearing the system clipboard does not erase earlier entries in Prism. Disable history when copying material that should never be retained.

History lives in GNOME Shell memory, without encryption. It is excluded from settings, layout exports and backups. It offers no protection against other code running in the Shell process or anyone with access to process memory. Clearing history drops references and cannot guarantee immediate memory erasure. Disabling history or Prism, removing the last Clipboard widget or ending the session clears the history. Re-enabling capture starts with future copies.

Prism watches the regular clipboard, ignoring mouse selections. Capture continues behind windows and pauses when all Clipboard cards are explicitly hidden, the session locks, the display sleeps or Prism suspends. GNOME may unload extensions when locking, which also clears history.
