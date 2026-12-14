import { Capacitor,SystemBars } from '@capacitor/core';
export async function setNativeImmersive(hidden:boolean) {
  if(Capacitor.getPlatform()==='ios') {
    if(hidden)await SystemBars.hide({animation:'NONE'});
    else await SystemBars.show({animation:'NONE'});
  }
}
