AppState.busy=true;
tabDraft.open().then(count=>{
AppState.busy=false;
AppState.ready=true;
__wfPipelineReady = true;
mountCommandIcons();
setToolTab('start');
render();
applyAppModeUi(savedAppMode);
if(count)announce('已恢复上次文稿，共 '+count+' 页，当前第 '+(activeIndex()+1)+' 页。');
});

