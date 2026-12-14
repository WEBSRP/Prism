import Gio from 'gi://Gio';

// One asynchronous package read shared by all instances in this process.
let loading;

function readCollection(path) {
  return new Promise((resolve, reject) => {
    Gio.File.new_for_path(path).load_contents_async(null, (file, result) => {
      try {
        const [, bytes] = file.load_contents_finish(result);
        if (bytes.length > 256000) throw Error('Oversized quote collection');
        const rows = JSON.parse(new TextDecoder().decode(bytes));
        if (!Array.isArray(rows) || !rows.length || rows.length > 1000 || rows.some(row =>
          !Array.isArray(row) || row.length !== 2 || row.some(s => typeof s !== 'string' || !s.trim() || s.length > 160)))
          throw Error('Invalid quote collection');
        resolve(rows.map(([text, author]) => ['Famous', text, author]));
      } catch (error) {
        reject(error);
      }
    });
  });
}

export function loadLibrary(path) {
  loading ??= readCollection(path + '/assets/quotes.local.json').catch(() =>
    readCollection(path + '/assets/quotes.json')).catch(error => {
    loading = null;
    throw error;
  });
  return loading;
}
