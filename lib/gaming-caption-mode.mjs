export const captionModes={automatic:'Automatic',full:'Full captions only',selective:'Selective captions only',none:'No captions'};
export const selectedCaptionMode=value=>['full','selective','none'].includes(value)?value:null;
export const captionReason=value=>typeof value==='string'&&/^[A-Z][A-Z_0-9]{1,79}$/.test(value)?value:null;
