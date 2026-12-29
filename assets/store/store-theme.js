(function(){
  var t;
  try{t=localStorage.getItem("sr_theme")}catch(e){}
  if(t!=="light"&&t!=="dark")t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
  document.documentElement.setAttribute("data-theme",t);
  var m=document.querySelector('meta[name="theme-color"]');
  if(m)m.content=t==="dark"?"#1C130A":"#FFF8EA";
})()
