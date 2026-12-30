
  const cmd=value.split(':')[0]
  if(['login','reset','resetok','loginas','online','example','restore','restoreok','clearDb','eraseAll','eraseOk','backup','security','pinEdit','storeDelete','deleteContact','rights','users'].includes(cmd))
    return toast('Для общей базы Preview это действие недоступно')
  if(cmd==='archiveLoss'&&dir()){
    const item=Number(value.split(':')[1])
    if(!db.items[item]||db.items[item].hidden)return toast('Обновите каталог')
    return newDoc('loss',item)
  }
