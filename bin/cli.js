#!/usr/bin/env node

/**
 * Payload Block Thumbnails CLI
 *
 * Commands:
 *   init      - Initialize thumbnail generation in your project
 *   generate  - Generate thumbnails for all blocks
 *   scan      - Scan and list all blocks in your project
 */

import { program } from 'commander'
import chalk from 'chalk'
import * as fs from 'fs'
import * as path from 'path'
import { glob } from 'glob'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const TEMPLATES_DIR = path.join(__dirname, '..', 'templates')

program
  .name('payload-block-thumbnails')
  .description('Generate block thumbnails for Payload CMS admin')
  .version('1.0.0')

// INIT command
program
  .command('init')
  .description('Initialize thumbnail generation in your Payload CMS project')
  .option('-f, --force', 'Overwrite existing files')
  .action(async (options) => {
    console.log(chalk.blue('\n🎨 Payload Block Thumbnails - Init\n'))

    const cwd = process.cwd()

    // Check if this is a Payload project
    const packageJsonPath = path.join(cwd, 'package.json')
    if (!fs.existsSync(packageJsonPath)) {
      console.log(chalk.red('❌ No package.json found. Are you in a Node.js project?'))
      process.exit(1)
    }

    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'))
    const hasPayload = packageJson.dependencies?.payload || packageJson.devDependencies?.payload

    if (!hasPayload) {
      console.log(chalk.yellow('⚠️  Payload CMS not found in dependencies. Continuing anyway...'))
    }

    // Create directories
    const dirs = [
      'scripts',
      'public/thumbnails',
      'src/app/(frontend)/block-preview/[slug]'
    ]

    for (const dir of dirs) {
      const fullPath = path.join(cwd, dir)
      if (!fs.existsSync(fullPath)) {
        fs.mkdirSync(fullPath, { recursive: true })
        console.log(chalk.green(`✅ Created: ${dir}`))
      } else {
        console.log(chalk.gray(`⏭️  Exists: ${dir}`))
      }
    }

    // Copy template files
    const templates = [
      { src: 'generate-thumbnails.ts', dest: 'scripts/generate-thumbnails.ts' },
      { src: 'block-preview-page.tsx', dest: 'src/app/(frontend)/block-preview/[slug]/page.tsx' },
      { src: 'mockData.ts', dest: 'src/app/(frontend)/block-preview/[slug]/mockData.ts' }
    ]

    for (const template of templates) {
      const srcPath = path.join(TEMPLATES_DIR, template.src)
      const destPath = path.join(cwd, template.dest)

      if (fs.existsSync(destPath) && !options.force) {
        console.log(chalk.yellow(`⏭️  Skipped (exists): ${template.dest}`))
        continue
      }

      if (fs.existsSync(srcPath)) {
        fs.copyFileSync(srcPath, destPath)
        console.log(chalk.green(`✅ Created: ${template.dest}`))
      } else {
        console.log(chalk.red(`❌ Template not found: ${template.src}`))
      }
    }

    // Add npm script if not exists
    if (!packageJson.scripts?.['generate:thumbnails']) {
      packageJson.scripts = packageJson.scripts || {}
      packageJson.scripts['generate:thumbnails'] = 'npx tsx scripts/generate-thumbnails.ts'
      fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2) + '\n')
      console.log(chalk.green('✅ Added npm script: generate:thumbnails'))
    }

    console.log(chalk.blue('\n📋 Next steps:\n'))
    console.log('1. Run: ' + chalk.cyan('npx payload-block-thumbnails scan'))
    console.log('   This will list all blocks and generate mockData.ts\n')
    console.log('2. Edit: ' + chalk.cyan('src/app/(frontend)/block-preview/[slug]/mockData.ts'))
    console.log('   Add mock data for each block\n')
    console.log('3. Run: ' + chalk.cyan('npm run dev'))
    console.log('   Start your dev server\n')
    console.log('4. Run: ' + chalk.cyan('npm run generate:thumbnails'))
    console.log('   Generate the thumbnails\n')
  })

// SCAN command
program
  .command('scan')
  .description('Scan project for blocks and generate mock data template')
  .option('-o, --output <path>', 'Output path for mockData.ts')
  .action(async (options) => {
    console.log(chalk.blue('\n🔍 Scanning for blocks...\n'))

    const cwd = process.cwd()
    const blocksDir = path.join(cwd, 'src', 'blocks')

    if (!fs.existsSync(blocksDir)) {
      console.log(chalk.red('❌ No src/blocks directory found'))
      process.exit(1)
    }

    // Find all config.ts files
    const configFiles = await glob(`${blocksDir}/*/config.ts`)
    const blocks = []

    for (const configFile of configFiles) {
      const content = fs.readFileSync(configFile, 'utf-8')
      const slugMatch = content.match(/slug:\s*['"]([^'"]+)['"]/)
      const blockFolder = path.basename(path.dirname(configFile))

      if (slugMatch) {
        blocks.push({
          folder: blockFolder,
          slug: slugMatch[1],
          configPath: configFile,
          hasImageURL: content.includes('imageURL')
        })
      }
    }

    console.log(chalk.green(`Found ${blocks.length} blocks:\n`))

    for (const block of blocks) {
      const status = block.hasImageURL ? chalk.green('✓ imageURL') : chalk.yellow('○ no imageURL')
      console.log(`  ${chalk.cyan(block.slug.padEnd(30))} ${status}`)
    }

    // Generate mockData template
    const outputPath = options.output || path.join(cwd, 'src/app/(frontend)/block-preview/[slug]/mockData.ts')

    const mockDataTemplate = `// Mock data for block previews
// Generated by payload-block-thumbnails
// Add your mock data for each block

export const blockMockData: Record<string, any> = {
${blocks.map(b => `  ${b.slug}: {
    blockType: '${b.slug}',
    // TODO: Add mock data for ${b.folder}
  },`).join('\n\n')}
}

export const blockSlugs = Object.keys(blockMockData)
`

    fs.writeFileSync(outputPath, mockDataTemplate)
    console.log(chalk.green(`\n✅ Generated: ${outputPath}`))
    console.log(chalk.yellow('\n⚠️  Remember to add mock data for each block!'))
  })

// ADD-IMAGEURL command
program
  .command('add-urls')
  .description('Add imageURL to all block configs')
  .option('--dry-run', 'Show what would be changed without making changes')
  .action(async (options) => {
    console.log(chalk.blue('\n🖼️  Adding imageURL to block configs...\n'))

    const cwd = process.cwd()
    const blocksDir = path.join(cwd, 'src', 'blocks')
    const configFiles = await glob(`${blocksDir}/*/config.ts`)

    let updated = 0
    let skipped = 0

    for (const configFile of configFiles) {
      let content = fs.readFileSync(configFile, 'utf-8')
      const slugMatch = content.match(/slug:\s*['"]([^'"]+)['"]/)

      if (!slugMatch) continue

      const slug = slugMatch[1]

      if (content.includes('imageURL')) {
        console.log(chalk.gray(`⏭️  ${slug} - already has imageURL`))
        skipped++
        continue
      }

      const imageURL = `/thumbnails/${slug}.png`
      const newContent = content.replace(
        /slug:\s*['"]([^'"]+)['"](,?)/,
        `slug: '$1',\n  imageURL: '${imageURL}'$2`
      )

      if (options.dryRun) {
        console.log(chalk.yellow(`🔍 ${slug} - would add imageURL: ${imageURL}`))
      } else {
        fs.writeFileSync(configFile, newContent)
        console.log(chalk.green(`✅ ${slug} - added imageURL: ${imageURL}`))
      }
      updated++
    }

    console.log(chalk.blue(`\n📊 Summary: ${updated} updated, ${skipped} skipped`))

    if (options.dryRun) {
      console.log(chalk.yellow('\n(Dry run - no files were modified)'))
    }
  })

// GENERATE command
program
  .command('generate')
  .description('Generate thumbnails (runs the generate script)')
  .option('-u, --url <url>', 'Base URL of dev server', 'http://localhost:3000')
  .action(async (options) => {
    console.log(chalk.blue('\n📸 Generating thumbnails...\n'))
    console.log(chalk.yellow('Please use: npm run generate:thumbnails'))
    console.log(chalk.gray('(The script needs to run in your project context)\n'))
  })

program.parse()
