import {describe, expect, it} from "vitest";
import {matchingApplication, matchQuery} from "./clientApplicationMatch";

const person = {name:"Тестовый Иван Иванович",phone:"+7 (000) 000-17-83"};
const app = {...person, name:" тестовый   ИВАН Иванович ",phone:"80000001783", id:4,
  status:"new" as const,clientId:null, birthDate:null, passportSeries:null, passportNumber:null};

describe("Подстановка анкеты из заявки",()=>{
  it("редактирование, закрытая подсказка и явная заявка не читают общий кэш",()=>{
    expect(matchQuery(person,true)).toBe("");
    expect(matchingApplication(person,[app],true)).toBeNull();
  });
  it("нужны полные имя и телефон, сравнение независимо от оформления",()=>{
    expect(matchingApplication(person,[app],false)).toEqual(app);
    for(const input of [{phone:""},{name:"Иван"},{phone:"700000"},{name:"Соловьёв Игорь"},{phone:"70000001111"},{name:"Тестовый Иван"}]){
      expect(matchingApplication({...person,...input},[app],false)).toBeNull();
    }
  });
  it("не выбирает первую из нескольких, закрытые и чужие анкеты",()=>{
    expect(matchingApplication(person,[app,{...app,id:7}],false)).toBeNull();
    for(const status of ["rejected","accepted","spam","cancelled"] as const)
      expect(matchingApplication(person,[{...app,status}],false)).toBeNull();
    expect(matchingApplication(person,[{...app,clientId:15}],false)).toBeNull();
    expect(matchingApplication(person,[{...app,purpose:"sale"}],false)).toBeNull();
    expect(matchingApplication(person,[{...app,name:"Другой Человек"},app],false)).toEqual(app);
  });
  it("отклоняет противоречия в дате рождения или документе",()=>{
    expect(matchingApplication({...person,birth:"21.05.1990"},[{...app,birthDate:"1990-05-22"}],false)).toBeNull();
    expect(matchingApplication({...person,passNum:"123456"},[{...app,passportNumber:"234567"}],false)).toBeNull();
  });
});
