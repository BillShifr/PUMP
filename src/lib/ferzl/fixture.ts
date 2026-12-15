import { ageOn, matchesCriteria, periodBefore, type Criterion } from "../domain";
import { type ShowcaseRow } from "./csv";

export const DEMO_ORG = {
  name: "Городская поликлиника № 7",
  moCode: "650007",
  moOid: "1.2.643.5.1.13.13.12.2.66.9007",
  ogrn: "1026600009007",
  okato: "65000",
  branchId: "1.2.643.5.1.13.13.12.2.66.9007.0.1",
};

export type FixtureAttachment = {
  areaType: string;
  attachMethod: string;
  fundingType: string;
  dateBegin: string;
  dateEnd: string | null;
  depCode: string;
  depKind: string;
  areaId: string;
  doctorId: string;
  doctorBegin: string | null;
  status: string;
};

export type FixturePerson = {
  enp: string;
  oip: string;
  surname: string;
  firstName: string;
  patronymic: string;
  birthDay: string;
  gender: "1" | "2";
  policyType: string;
  policyStatus: string;
  smoCode: string;
  smoName: string;
  smoOgrn: string;
  smoOkato: string;
  attachments: FixtureAttachment[];
};

const LOCAL_SMO = {
  smoCode: "66001",
  smoName: "Учебная СМО",
  smoOgrn: "1026600000001",
  smoOkato: "65000",
};

const OTHER_SMO = {
  smoCode: "77001",
  smoName: "Иногородняя СМО",
  smoOgrn: "1027700000001",
  smoOkato: "45000",
};

export const FIXTURE: FixturePerson[] = [
  {
    enp: "9999000000000001",
    oip: "enc:demo:0001",
    surname: "Соколова",
    firstName: "Мария",
    patronymic: "Игоревна",
    birthDay: "1986-03-12",
    gender: "2",
    policyType: "Ц",
    policyStatus: "действует",
    ...LOCAL_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "2",
        fundingType: "1",
        dateBegin: "2022-04-04",
        dateEnd: null,
        depCode: "THER-1",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-1",
        doctorId: "mr-1001",
        doctorBegin: "2022-04-04",
        status: "действует",
      },
      {
        areaType: "3",
        attachMethod: "1",
        fundingType: "2",
        dateBegin: "2022-04-04",
        dateEnd: null,
        depCode: "STOM-1",
        depKind: "Стоматологическое отделение",
        areaId: "area-stom-1",
        doctorId: "mr-1002",
        doctorBegin: "2022-04-04",
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000002",
    oip: "enc:demo:0002",
    surname: "Лебедев",
    firstName: "Павел",
    patronymic: "Сергеевич",
    birthDay: "1974-11-02",
    gender: "1",
    policyType: "Ц",
    policyStatus: "действует",
    ...LOCAL_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "1",
        fundingType: "1",
        dateBegin: "2019-01-15",
        dateEnd: null,
        depCode: "THER-2",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-2",
        doctorId: "mr-1003",
        doctorBegin: "2024-02-01",
        status: "действует",
      },
      {
        areaType: "4",
        attachMethod: "1",
        fundingType: "1",
        dateBegin: "2019-01-15",
        dateEnd: null,
        depCode: "SMP-1",
        depKind: "Скорая помощь",
        areaId: "area-smp-1",
        doctorId: "",
        doctorBegin: null,
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000003",
    oip: "enc:demo:0003",
    surname: "Орлова",
    firstName: "Анна",
    patronymic: "Викторовна",
    birthDay: "1992-07-21",
    gender: "2",
    policyType: "Э",
    policyStatus: "действует",
    ...LOCAL_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "3",
        fundingType: "1",
        dateBegin: "2024-09-01",
        dateEnd: null,
        depCode: "THER-1",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-1",
        doctorId: "mr-1001",
        doctorBegin: "2024-09-01",
        status: "действует",
      },
      {
        areaType: "2",
        attachMethod: "3",
        fundingType: "2",
        dateBegin: "2024-09-01",
        dateEnd: null,
        depCode: "GYN-1",
        depKind: "Женская консультация",
        areaId: "area-gyn-1",
        doctorId: "mr-1004",
        doctorBegin: "2024-09-01",
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000004",
    oip: "enc:demo:0004",
    surname: "Кузнецов",
    firstName: "Илья",
    patronymic: "Андреевич",
    birthDay: "2016-01-09",
    gender: "1",
    policyType: "Ц",
    policyStatus: "действует",
    ...LOCAL_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "2",
        fundingType: "1",
        dateBegin: "2016-02-01",
        dateEnd: null,
        depCode: "THER-1",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-1",
        doctorId: "mr-1001",
        doctorBegin: "2023-09-01",
        status: "действует",
      },
      {
        areaType: "5",
        attachMethod: "1",
        fundingType: "1",
        dateBegin: "2016-02-01",
        dateEnd: null,
        depCode: "FAP-1",
        depKind: "ФАП",
        areaId: "area-fap-1",
        doctorId: "mr-1005",
        doctorBegin: "2020-01-10",
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000005",
    oip: "enc:demo:0005",
    surname: "Морозова",
    firstName: "Елена",
    patronymic: "Павловна",
    birthDay: "1958-05-30",
    gender: "2",
    policyType: "П",
    policyStatus: "действует",
    ...LOCAL_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "4",
        fundingType: "1",
        dateBegin: "2025-03-01",
        dateEnd: null,
        depCode: "THER-2",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-2",
        doctorId: "mr-1003",
        doctorBegin: "2025-03-01",
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000006",
    oip: "enc:demo:0006",
    surname: "Волков",
    firstName: "Артём",
    patronymic: "Николаевич",
    birthDay: "1999-09-14",
    gender: "1",
    policyType: "Ц",
    policyStatus: "действует",
    ...OTHER_SMO,
    attachments: [
      {
        areaType: "3",
        attachMethod: "2",
        fundingType: "2",
        dateBegin: "2025-11-12",
        dateEnd: null,
        depCode: "STOM-1",
        depKind: "Стоматологическое отделение",
        areaId: "area-stom-1",
        doctorId: "mr-1002",
        doctorBegin: "2025-11-12",
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000007",
    oip: "enc:demo:0007",
    surname: "Белова",
    firstName: "Дарья",
    patronymic: "Олеговна",
    birthDay: "2001-12-03",
    gender: "2",
    policyType: "Ц",
    policyStatus: "действует",
    ...OTHER_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "2",
        fundingType: "1",
        dateBegin: "2026-01-20",
        dateEnd: null,
        depCode: "THER-1",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-1",
        doctorId: "mr-1001",
        doctorBegin: "2026-01-20",
        status: "действует",
      },
    ],
  },
  {
    enp: "9999000000000008",
    oip: "enc:demo:0008",
    surname: "Григорьев",
    firstName: "Сергей",
    patronymic: "Петрович",
    birthDay: "1965-02-28",
    gender: "1",
    policyType: "Ц",
    policyStatus: "действует",
    ...LOCAL_SMO,
    attachments: [
      {
        areaType: "1",
        attachMethod: "1",
        fundingType: "1",
        dateBegin: "2018-06-01",
        dateEnd: "2026-06-01",
        depCode: "THER-2",
        depKind: "Терапевтическое отделение",
        areaId: "area-ther-2",
        doctorId: "mr-1003",
        doctorBegin: "2018-06-01",
        status: "прекращено",
      },
    ],
  },
];

export function findFixture(enp: string): FixturePerson | undefined {
  return FIXTURE.find((person) => person.enp === enp);
}

export function mockShowcase(dt: string, criteria: Criterion[]): ShowcaseRow[] {
  const period = periodBefore(dt);
  const [month, year] = period.split(".");
  const on = `${year}-${month}-01`;
  const rows: ShowcaseRow[] = [];
  for (const person of FIXTURE) {
    for (const attachment of person.attachments) {
      const row: ShowcaseRow = {
        period,
        periodDate: on,
        enp: person.enp,
        smoCode: person.smoCode,
        smoName: person.smoName,
        smoOkato: person.smoOkato,
        gender: person.gender,
        age: String(ageOn(person.birthDay, on)),
        moCode: DEMO_ORG.moCode,
        moId: DEMO_ORG.moOid,
        moName: DEMO_ORG.name,
        moTerritory: DEMO_ORG.okato,
        branchId: DEMO_ORG.branchId,
        depCode: attachment.depCode,
        depKind: attachment.depKind,
        areaId: attachment.areaId,
        fundingType: attachment.fundingType,
        areaType: attachment.areaType,
        attachMethod: attachment.attachMethod,
        dateBegin: attachment.dateBegin,
        dateEnd: attachment.dateEnd,
        doctorId: attachment.doctorId,
        doctorBegin: attachment.doctorBegin,
        attachStatus: attachment.status,
      };
      const comparable: Record<string, string> = {
        smo_okato: row.smoOkato,
        smo: row.smoCode,
        mo_f_id: row.branchId,
        mo_dep_id: row.depCode,
        area_type: row.areaType,
        attach_method: row.attachMethod,
        area_id: row.areaId,
      };
      if (matchesCriteria(comparable, criteria)) rows.push(row);
    }
  }
  return rows;
}
