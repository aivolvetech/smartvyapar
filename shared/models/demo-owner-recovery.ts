/** Recovery is limited to an isolated, packaged demonstration before policy activation. */
export function canRecoverDemoOwner(input:{packaged:boolean;demoMarker:boolean;isolated:boolean;demo:boolean;activePolicy:boolean;actorRole:string;temporaryPassword:boolean;customRole:boolean}):boolean {
  return input.packaged && input.demoMarker && input.isolated && input.demo && !input.activePolicy &&
    input.actorRole==='COMPANY_ADMIN' && !input.temporaryPassword && !input.customRole;
}
