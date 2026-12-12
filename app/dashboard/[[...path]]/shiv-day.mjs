const zone = 'Asia/Kolkata';
export const shivDate = new Intl.DateTimeFormat('en-IN',{timeZone:zone,dateStyle:'full'});
export const shivTime = new Intl.DateTimeFormat('en-IN',{timeZone:zone,hour:'numeric',minute:'2-digit'});
const stamp = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const hours = new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'numeric',hourCycle:'h23'});

export const dayKey = date => stamp.format(date);
export const displayDay = key => new Date(key+'T12:00:00+05:30');
export function shiftDay(key,amount){
  const date = new Date(key+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}
export function weekOf(key){
  const day = new Date(key+'T00:00:00Z').getUTCDay();
  const monday = shiftDay(key,-((day+6)%7));
  return Array.from({length:7},(_,i)=>shiftDay(monday,i));
}
export function greetingAt(date){
  const hour = Number(hours.format(date));
  return hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
}

export function monthOf(day,offset=0){
  const year=Number(day.slice(0,4)),month=Number(day.slice(5,7))-1;
  const date=new Date(Date.UTC(year,month+offset,1));
  const start=date.toISOString().slice(0,10);
  date.setUTCMonth(date.getUTCMonth()+1,0);
  return [start,date.toISOString().slice(0,10)];
}
