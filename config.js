// Firebase web settings. These are safe to publish: access is controlled by firestore.rules.
export default {
  firebase: {
    apiKey: 'AIzaSyBPu5nfJROpM2mtu_y9fq49C8r5PqIn6UA',
    authDomain: 'urban-orders-e992.firebaseapp.com',
    projectId: 'urban-orders-e992',
    appId: '1:381857767018:web:76957dbafd486f6ffab413'
  },

  title: 'הזמנות אורבן',               // header and the invite message
  countryCode: '972',                  // turns 050-1234567 into a WhatsApp number
  messageHead: 'היי הזמנה לאורבן:',    // default first line of a vendor message (each vendor can change it in ניהול)
  shifts: [{ k: 'open', label: 'פתיחה' }, { k: 'close', label: 'סגירה' }],
  dayStartHour: 5,                     // repeating tasks: the day (and week, month) turns over at 5 AM, after closing

  emulator: location.hostname === 'localhost' && location.search.includes('emu')  // local testing only
};
