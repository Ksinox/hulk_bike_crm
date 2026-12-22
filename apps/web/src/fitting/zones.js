// Безопасные прямоугольники UV и пропорции макетов. Направления по ходу движения.
export const slots={}
function add(id,name,part,rect,ratio,view,other){
  slots[id]={id,name,part,rect,ratio,view,other}
}
add('Number','Клюв · верх','Nose',[.286,.046,.428,.136],1.64,'Клюв')
add('Face','Клюв · центр','Nose',[.157,.554,.686,.41],.78,'Клюв')
add('Word','Центр · доп. надпись','Nose',[.233,.492,.534,.055],4.6,'Клюв')
add('StripeL','Клюв · левая грань','Nose',[.838,.037,.157,.737],.125,'Клюв','StripeR')
add('StripeR','Клюв · правая грань','Nose',[.005,.037,.157,.737],.125,'Клюв','StripeL')
add('Cowl','Кожух над фарой','Cowl',[.232,.119,.536,.269],2.65,'Кожух')
for(const left of [true,false]){
  const side=left?'L':'R',other=left?'R':'L',word=left?'левый':'правый'
  const panel=left?'Left':'Right',view=left?'Левый борт':'Правый борт'
  add('Mirror'+side,'Зеркало · '+(left?'левое':'правое'),'Mirror'+side,[.152,.18,.696,.64],1.43,left?'Левое зеркало':'Правое зеркало','Mirror'+other)
  add(panel,view,panel,[left?.12:.35,.132,.53,.73],2.96,view,left?'Right':'Left')
  add('Lower'+side,'Вставка под бортом · '+(left?'левая':'правая'),'Lower'+side,[left?.091:.568,.083,.341,.763],4.24,view,'Lower'+other)
  add('Rail'+side,'Порог · '+word,'Rail'+side,[left?.337:.397,.126,.266,.723],5.4,left?'Левый порог':'Правый порог','Rail'+other)
}
add('Rear','Задний брызговик','Rear',[.108,.277,.784,.644],.52,'Брызговик')
// Границы общие для текстуры, попадания луча и подсветки.
export const crown=.191
// Контур идёт от плеча у руля вдоль впадины у вентиляции к нижнему сгибу.
export const rib=[[0,.176],[.092,.194],[crown,.232],[.31,.247],[.48,.21],[.72,.178],[.9,0],[1,0]]
export function edgeAt(v){
  for(let i=1;i<rib.length;i++){
    const [end,right]=rib[i]
    if(v>end)continue
    const [start,left]=rib[i-1]
    return left+(right-left)*(v-start)/(end-start)
  }
  return 0
}
export function noseArea(u,v){
  const cut=edgeAt(v)
  if(u<cut)return 'StripeR'
  if(u>1-cut)return 'StripeL'
  return v<crown?'Number':'Face'
}
export function region(id){
  const path=new Path2D()
  if(!['Number','Face','StripeL','StripeR'].includes(id)){
    path.rect(0,0,1,1)
    return path
  }
  const points=rib.filter(([v])=>id==='Number'?v<=crown:id==='Face'?v>=crown:v<=.9)
  for(const [v,x] of points)path.lineTo(id==='StripeR'?0:id==='StripeL'?1-x:x,v)
  for(const [v,x] of points.reverse())path.lineTo(id==='StripeR'?x:id==='StripeL'?1:1-x,v)
  path.closePath()
  return path
}
export function geometryByZone(geometry){
  const {uv}=geometry.attributes,index=geometry.index,groups={}
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
    const id=noseArea((uv.getX(a)+uv.getX(b)+uv.getX(c))/3,(uv.getY(a)+uv.getY(b)+uv.getY(c))/3)
    ;(groups[id]??=[]).push(a,b,c)
  }
  return groups
}
