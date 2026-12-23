// Only the workspace address and this tab's session token are kept in the browser.
(() => {
  const ref=()=>location.hash.slice(1);
  const key=()=>"placement-demo-session-"+ref();
  async function api(path,data) {
    const response=await fetch("/api"+path,{
      method:data===undefined?"GET":"POST",cache:"no-store",
      headers:{"Content-Type":"application/json","X-Workspace":ref(),
               "Authorization":"Bearer "+(sessionStorage.getItem(key())||"")},
      body:data===undefined?undefined:JSON.stringify(data)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||"Workspace unavailable.");
    return result;
  }
  async function request(path,data){
    if(path==="/session" && !ref())return {role:null};
    if(path==="/login"){
      if(!ref()){
        const {room}=await api("/rooms",{});
        history.replaceState(null,"","#"+room);
      }
      const result=await api(path,data);
      sessionStorage.setItem(key(),result.token);
      return result;
    }
    const result=await api(path,data);
    if(path==="/logout")sessionStorage.removeItem(key());
    return result;
  }
  window.placementDemo={request,reset:()=>{location.replace(location.pathname);location.reload();}};
})();
