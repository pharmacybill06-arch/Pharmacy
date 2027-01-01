import * as FileSystem from 'expo-file-system/legacy';

const UTI = {
  'application/pdf': 'com.adobe.pdf',
  'text/csv': 'public.comma-separated-values-text',
};

/**
 * Save a generated file to the cache and open the phone's share sheet.
 * Returns null, or a message for the user when the file was saved but can't be shared.
 */
export async function shareFile({ base64, fileName, mimeType }) {
  const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });

  // Loaded lazily: a build without this native module then fails only here, instead of
  // crashing expo-router's route scan for every screen.
  let Sharing;
  try {
    Sharing = await import('expo-sharing');
  } catch (e) {
    console.error('[Share] expo-sharing unavailable:', e);
    return `${fileName} save ho gayi, par share ke liye app update karein.`;
  }
  if (!(await Sharing.isAvailableAsync())) return `${fileName} save ho gayi, par is phone me share nahi hota.`;

  const type = mimeType.split(';')[0];
  await Sharing.shareAsync(fileUri, {
    mimeType: type,
    dialogTitle: `Share ${fileName}`,
    UTI: UTI[type] || 'org.openxmlformats.spreadsheetml.sheet',
  });
  return null;
}
