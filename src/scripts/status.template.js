/* Live open/closed status for store cards. Times are Baytown (America/Chicago). */
(function(){
  var HOURS=__HOURS__; /* minutes from midnight; Sun closed */
  /* Each store with its special days, format 'YYYY-MM-DD'. null = closed all day, [open,close] = special hours in minutes. */
  var STORES=__STORES__;
  var DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  function fmt(m){var h=Math.floor(m/60),mi=m%60,ap=h>=12?'pm':'am';h=h%12||12;return h+(mi?':'+('0'+mi).slice(-2):':00')+ap;}
  function now(){
    var p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,weekday:'short'}).formatToParts(new Date()),o={};
    p.forEach(function(x){o[x.type]=x.value;});
    return {date:o.year+'-'+o.month+'-'+o.day,dow:DAYS.indexOf(o.weekday),min:(parseInt(o.hour,10)%24)*60+parseInt(o.minute,10)};
  }
  /* Yearly closures: Jan 1, Memorial Day (last Mon of May), Jul 4, Labor Day (first Mon of Sep), Dec 25. */
  function isHoliday(date){
    var y=+date.slice(0,4),mo=+date.slice(5,7),d=+date.slice(8,10);
    if((mo===1&&d===1)||(mo===7&&d===4)||(mo===12&&d===25))return true;
    var dow=new Date(Date.UTC(y,mo-1,d)).getUTCDay();
    if(mo===5&&dow===1&&d+7>31)return true;
    if(mo===9&&dow===1&&d<=7)return true;
    return false;
  }
  function hoursFor(st,date,dow){return st.special.hasOwnProperty(date)?st.special[date]:(isHoliday(date)?null:HOURS[dow]);}
  function ymd(add,n){var d=new Date(Date.UTC(+n.date.slice(0,4),+n.date.slice(5,7)-1,+n.date.slice(8,10)+add));return d.toISOString().slice(0,10);}
  function status(st){
    var n=now(),h=hoursFor(st,n.date,n.dow);
    if(h){
      if(n.min>=h[0]&&n.min<h[1]){var left=h[1]-n.min;return {open:true,text:'Open now',sub:(left<=60?'Closing soon · ':'')+'Closes '+fmt(h[1])};}
      if(n.min<h[0])return {open:false,text:'Closed',sub:'Opens today at '+fmt(h[0])};
    }
    for(var i=1;i<=8;i++){
      var d=(n.dow+i)%7,hh=hoursFor(st,ymd(i,n),d);
      if(hh)return {open:false,text:'Closed',sub:'Opens '+(i===1?'tomorrow':DAYS[d])+' at '+fmt(hh[0])};
    }
    return {open:false,text:'Closed',sub:''};
  }
  /* Badges not tied to one store: one status when both stores match, otherwise name each store. */
  function combined(all){
    var a=all[0],b=all[1];
    if(a.open===b.open&&a.sub===b.sub)return a;
    if(a.open!==b.open){
      var o=a.open?0:1;
      return {open:true,text:STORES[o].name+' open',sub:STORES[1-o].name+' closed'};
    }
    return {open:a.open,text:a.text,sub:all.map(function(s,i){return STORES[i].name+': '+s.sub.charAt(0).toLowerCase()+s.sub.slice(1);}).join(', ')};
  }
  function render(){
    var all=STORES.map(status),both=combined(all);
    [].forEach.call(document.querySelectorAll('[data-open-status]'),function(el){
      var id=el.getAttribute('data-open-status'),s=both;
      STORES.forEach(function(st,i){if(st.id===id)s=all[i];});
      el.className='ostat '+(s.open?'is-open':'is-closed');
      el.innerHTML='<span class="od" aria-hidden="true"></span><strong>'+s.text+'</strong>'+(s.sub?' <span class="os">· '+s.sub+'</span>':'');
    });
  }
  render();setInterval(render,60000);
})();
