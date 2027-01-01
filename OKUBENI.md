# Muhasebeci – web / iPhone sürümü

- Derleme gerekmez; bu klasör olduğu gibi HTTPS bir adrese konur. Kayıtlar yalnızca cihazdaki IndexedDB'de durur.
- Bir dosya değişince `sw.js` içindeki `SURUM` artırılmalı, yoksa telefonlar eski sürümü kullanmaya devam eder.
- Denemek için: `python -m http.server 8765` ve http://127.0.0.1:8765
- Testler (üst klasörde): `node --test web-test/`
- Kişisel yedek dosyalarını bu klasöre koyma; buradaki her şey internette yayınlanır.
