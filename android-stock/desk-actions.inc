
  const cmd=value.split(':')[0]
  if(['login','reset','resetok','loginas','online','example','restore','restoreok','clearDb','eraseAll','eraseOk','backup','security','pinEdit','storeDelete','deleteContact','rights','users'].includes(cmd))
    return toast('Для общей базы Preview это действие недоступно')
