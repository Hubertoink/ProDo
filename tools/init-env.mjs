import {randomBytes} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const template=readFileSync(new URL('.env.example',root),'utf8')
const config=template.replace(/^POSTGRES_PASSWORD=/m,'POSTGRES_PASSWORD='+randomBytes(32).toString('hex'))
  .replace(/^PRODO_SETUP_TOKEN=/m,'PRODO_SETUP_TOKEN='+randomBytes(32).toString('hex'))
  .replace(/^PRODO_OPERATOR_TOKEN=/m,'PRODO_OPERATOR_TOKEN='+randomBytes(32).toString('hex'))
  .replace(/^PRODO_PROVIDER_KEY=/m,'PRODO_PROVIDER_KEY='+randomBytes(32).toString('base64'))
  .replace(/^PRODO_CANVA_KEY=/m,'PRODO_CANVA_KEY='+randomBytes(32).toString('base64'))
writeFileSync(new URL('.env',root),config,{flag:'wx',mode:0o600})
console.log('Konfiguration erstellt. Der einmalige Einrichtungscode steht in .env als PRODO_SETUP_TOKEN.')
