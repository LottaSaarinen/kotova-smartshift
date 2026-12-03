# Kotova SmartShift – demo

Selaimessa toimiva minidemo siivousyrityksen vuorosuunnitteluun, poikkeamien hallintaan ja asiakaskannattavuuteen. Kaikki aineisto on kuvitteellista.

## Käynnistys
```
bun install
bun run dev        # http://localhost:8080
bunx vitest run    # automaattiset testit
bun run build
```
Tila tallentuu selaimen LocalStorageen (avain `kotova-smartshift`, versioitu). "Palauta demotiedot" yläpalkissa palauttaa alkutilan.

## Arkkitehtuuri
- `src/domain/` – puhdas liiketoimintalogiikka ilman Reactia
  - `models/` tyypit ja suomenkieliset nimikkeet; rahat sentteinä, ajat minuutteina, päivät ISO-merkkijonoina
  - `scheduling/` siirtymämatriisi, päivän reitti ja kuormitus, validointimoottori, sijaishaku, ristiriidat, reittiehdotukset
  - `commands.ts` – ainoa tapa muuttaa tilaa. Puhtaat funktiot `(tila, syöte, nyt) => tulos`, jotka validoivat ennen muutosta ja kirjaavat tapahtumalokin
  - `profitability.ts` – kate, siirtymäkulujen kohdistus, simulaattori, tavoitehinta, asiakkuuden arvo
  - `demoData.ts` – deterministinen demoaineisto
- `src/state/` – React-tila ja versioitu LocalStorage
- `src/routes/` – näkymät: yleiskatsaus, vuorosuunnittelu, poikkeamat, työntekijät ja asiakkaat, kannattavuus, loki
- `src/test/` – Vitest-testit

## Liiketoimintalogiikka
- **Validointi** (`validation.ts`): estävät virheet (poissaolo, työpäivä, osaaminen, asiakkaan aikaikkuna, työaika, päällekkäisyys, siirtymäaika edelliseen/seuraavaan, päivän enimmäistyöaika) ja varoitukset (tauko, korkea kuormitus, vieras työntekijä).
- **Poissaolo**: työntekijän suunnitellut käynnit muuttuvat tilaan "odottaa uudelleenjärjestelyä" ja niistä syntyy poikkeama. Alkuperäinen työntekijä säilyy historiassa.
- **Asiakkaan peruutus vs. työntekijän este**: peruutus vapauttaa kapasiteetin (peruttu käynti ei kuormita eikä kuulu reittiin); työntekijän este vie käynnin poikkeamiin sijaishakuun.
- **Sijaishaku**: mahdottomat vaihtoehdot karsitaan validoinnilla, loput pisteytetään painoin siirtymä 35 %, kustannus 25 %, kuormitus 20 %, tuttuus 10 %, ajansiirto 10 %. Hylätyille näytetään syy; jos sijaista ei löydy, ehdotetaan vaihtoehtoisia päiviä.
- **Kannattavuus**: tuotot − (työ + kohdistetut siirtymät + tarvikkeet + muut kulut + hyvitykset). Siirtymä kahden käynnin välillä jaetaan puoliksi, kotoa lähtö ja kotiinpaluu kokonaan ensimmäiselle/viimeiselle käynnille. Luokat: ≥30 % hyvä, 15–30 % kohtalainen, <15 % heikko, negatiivinen tappiollinen. Toteutunut (4 vk, kirjatut työajat) ja suunniteltu (3 vk) näytetään erikseen, myös kate per työtunti.

## Oletukset
- Siirtymäaika kotoa ensimmäiseen ja viimeisestä kotiin on palkallista työaikaa.
- Tuntikulu sisältää sivukulut (30 €/h), kilometrikulu 0,53 €/km.
- Asiakkuuden arvo = jakson kate kuukausitasolle × 24 kk.
- Taukosääntö demossa: yli 6 h päivään on mahduttava vähintään 30 min yhtenäinen tauko käyntien väliin (siirtymää ei lasketa tauoksi).

## Keskeneräiset ominaisuudet
- Kiinteistöpalvelualan TES 2025–2028 -taukojen tarkka mallinnus (kahvitauot 4 h / 6 h, palkallinen vs. palkaton, taukojen näyttäminen kalenterissa, "Ehdota taukoa").
- Vapautuneen ajan automaattiset täyttöehdotukset asiakkaan peruutuksen jälkeen (vapaat jaksot lasketaan jo `findFreeSlots`-funktiolla).
- Sijaishaku on ahne (yksi käynti kerrallaan), ei globaali optimointi. Siirtymämatriisi on kuvitteellinen.
- Ei kirjautumista eikä palvelinta; E2E-testit puuttuvat.
