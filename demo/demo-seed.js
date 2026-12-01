// Demonstração: preenche a obra fictícia com algumas marcações na primeira vez
(async()=>{try{
  const O=window.OFFLINE;await O.ready;
  if(Object.keys(O.store).some(k=>k.startsWith('campo/'))||localStorage.getItem('mc-demo-seed'))return;
  const db=await window.claude.use('db');const now=Date.now();let r=12345;const rnd=()=>{r=(r*16807)%2147483647;return r/2147483647};
  const obs=['Executado conforme projeto','Sarjeta cai direto na caixa','Descida em calha, não em degraus','Mandar limpar','Falta rejunte'];
  for(let k=0;k<150;k++){const x=rnd();if(x<0.55)continue;const s=x<0.78?'S':x<0.9?'N':'X';
    await db.doc('campo/k'+k).set({s,at:new Date(now-Math.floor(rnd()*6)*864e5).toISOString(),by:'demo',src:'manual',...(rnd()<0.15?{o:obs[Math.floor(rnd()*obs.length)]}:{})})}
  await db.collection('extras').add({cod:'12.23.041',i:192,f:0.04,lado:'LE',q:3.7,obs:'Descida em calha junto à entrada d’água',L:null,at:new Date(now).toISOString(),by:'demo'});
  const FP=[[2,1],[3,2],[5,3],[9,4],[11,5],[12,6]];
  for(const [p,n] of FP)await db.collection('fotos').add({p,asset:'demo'+n,url:'fotos/f'+n+'.jpg',at:new Date(now-n*36e5).toISOString(),by:'demo'});
  const d=new Date(now-864e5),dia=new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);
  await db.doc('diario/d'+dia).set({data:dia,climaM:'Bom',climaT:'Nublado',equipe:'Encarregado 1, Pedreiro 3, Servente 6',equip:'Retroescavadeira 1, Caminhão basculante 2',ativ:'Descidas d’água entre as estacas 60 e 90 (LD).\nLimpeza de sarjetas no trecho urbano.',ocor:'Chuva rápida às 15h, sem paralisação.',fotos:[],by:'demo',atualizado:new Date(now).toISOString()});
  await O.limparEnviados();localStorage.setItem('mc-demo-seed','1');
}catch(e){console.warn('seed',e)}})();
