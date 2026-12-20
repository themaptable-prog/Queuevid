import fs from 'node:fs'
import { NtExecutable, NtExecutableResource } from 'pe-library'
import { Data, Resource } from 'resedit'

const [source, iconFile, output] = process.argv.slice(2)
const binary = NtExecutable.from(fs.readFileSync(source), {ignoreCert: true})
const resources = NtExecutableResource.from(binary)
const [group] = Resource.IconGroupEntry.fromEntries(resources.entries)
const icons = Data.IconFile.from(fs.readFileSync(iconFile)).icons.map(entry => entry.data)
Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons)
const [version] = Resource.VersionInfo.fromEntries(resources.entries)
version.setFileVersion(1, 4, 0, 0, 1033)
version.setProductVersion(1, 4, 0, 0, 1033)
for (const language of version.getAvailableLanguages()) {
  version.setStringValues(language, {
    CompanyName: 'Queuevid', ProductName: 'Queuevid', FileDescription: 'Queuevid media player',
    InternalName: 'Queuevid', OriginalFilename: 'Queuevid.exe',
    FileVersion: '1.4.0', ProductVersion: '1.4.0'
  })
}
version.outputToResourceEntries(resources.entries)
resources.outputResource(binary)
fs.writeFileSync(output, Buffer.from(binary.generate()))
