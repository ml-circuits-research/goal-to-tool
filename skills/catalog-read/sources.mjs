export const pantheon = Object.freeze({
    name: 'pantheon-1', world: 'k.biographies', type: 'k.biographies.person',
    revision: '26e95b9365ab7f36dc3bf2ef333571f599d8436b',
    inventory: '5477fc844d57f3434838fd93667c41de4fdab31ff176db43163001d3321bfc7b',
    source: 'pantheon-1 1.0', title: 'Pantheon 1.0 · recorded biographies',
    license: 'CC-BY-SA-4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    entities: 11341, identity: 'page_id', aliases: [], disambiguator: ['occupation', 'birth_year'],
    fields: ['birthplace', 'birth_year', 'occupation']
});
export const geonamesCities = Object.freeze({
    name: 'geonames-cities', world: 'k.city-records', type: 'k.city-records.city',
    revision: 'bd6f83a5cadcdf7596d4cf0377cd073598afd0ba',
    inventory: 'f556cab47fba4d48d5de84251b165fa2f229d2c4fc1316b3342bf01e2b0aadbf',
    source: 'geonames-cities 2026-12-10', title: 'GeoNames cities15000, snapshot 2026-12-10',
    license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    entities: 34272, identity: 'geoname_id', aliases: ['ascii_name_source'],
    delimitedAliases: ['alternate_names_source'], scope: 'country',
    disambiguator: ['country','admin1_code_source','feature_code_source'],
    fields: ['population','country','elevation','timezone']
});
export const catalogFactSources = Object.freeze({[pantheon.name]: pantheon,[geonamesCities.name]:geonamesCities});
export const catalogFactPolicies = Object.freeze(['pantheon.sop','geonames.sop']);
